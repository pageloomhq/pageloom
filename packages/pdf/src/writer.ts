/// <reference path="./jpeg-js.d.ts" />
import { type DisplayList, type FormFieldSpec, LAYERS, type Layer } from '@pageloom/display-list';
import { attachmentObjects, checkAttachments, type PdfAttachment } from './attachments';
import {
  type FontSlot,
  type FontUse,
  layerName,
  nameHex,
  opacityName,
  pageContent,
} from './content';
import { createEmbedder, type EmbeddedPage } from './embed';
import {
  checkEncryption,
  createEncryptor,
  type Encryptor,
  encryptStrings,
  type PdfEncryption,
} from './encrypt';
import { PdfError } from './error';
import { fontObjects } from './font/embed';
import { parseFont } from './font/sfnt';
import { fieldNamer, fieldObjects, HELVETICA_FONT, radioGroup, radioWidget } from './form';
import { sha256 } from './hash';
import { srgbProfile } from './icc';
import { imageObjects } from './image/embed';
import { ImageError } from './image/error';
import { imageInfo, MOST_PIXELS } from './image/info';
import {
  type CheckedMetadata,
  checkMetadata,
  INVOICE_LEVELS,
  type InvoiceLevel,
  infoDictionary,
  invoiceFileName,
  type PdfMetadata,
  textString,
  xmpPacket,
} from './metadata';
import { compressed, encodeObject, type ObjectBody } from './object';
import { checkOutline, outlineObjects, type PdfOutlineItem } from './outline';
import { type PdfDocument, parsePdf } from './parse';
import { createStructure, recordTags } from './structure';
import { formatNumber, hexByte, utf16Hex } from './syntax';

/** Receives the file in order. A returned promise is awaited before the next chunk. */
export type PdfSink = (chunk: Uint8Array) => void | Promise<void>;

export interface PdfResources {
  /** Static TrueType fonts. */
  fonts: { id: string; data: Uint8Array }[];
  /** The content of `harfbuzzjs/dist/harfbuzz-subset.wasm`. */
  subsetter: Uint8Array;
  /** PNG and JPEG files, which the platform has cleaned (adr/0046). */
  images?: { id: string; data: Uint8Array }[];
  /**
   * Pages of uploaded PDFs, each shown by a `pdfPage` command. `data` is the whole file and `page` counts from 1.
   * They are read when the writer is made, so a file that cannot be read fails before anything is written
   * (adr/0054).
   */
  pdfPages?: { id: string; data: Uint8Array; page: number }[];
  /** What the file says about itself (adr/0048). */
  metadata?: PdfMetadata;
  /** Whether the file has a structure tree, which it does unless this is false (adr/0049). */
  tagged?: boolean;
  /** Files carried inside the PDF, held as they are given (adr/0052). */
  attachments?: PdfAttachment[];
  /** The bookmarks a reader shows beside the pages, in order (adr/0080). */
  outline?: PdfOutlineItem[];
  /** Passwords and permissions: every string and stream is encrypted with AES-256 (adr/0122). */
  encryption?: PdfEncryption;
  /**
   * Writes a PDF/A-2b or 3b file: an sRGB output intent and the PDF/A identification in the XMP.
   * Encryption, pages of other PDFs and, for 2b, attachments are refused (adr/0123).
   */
  pdfA?: '2b' | '3b';
  /**
   * Writes a PDF/UA-1 file: the identification in the XMP. Needs a tagged file with a title and a
   * language, which are checked before anything is written (adr/0174).
   */
  pdfUA?: '1';
  /**
   * An e-invoice (Factur-X, ZUGFeRD 2, XRechnung): the XMP names the profile of the invoice's XML,
   * which must be attached as `factur-x.xml` (`xrechnung.xml` for XRECHNUNG), `text/xml`, to a
   * PDF/A-3b file (adr/0175).
   */
  invoice?: InvoiceLevel;
  /**
   * `cmyk` writes every colour and picture as inks (DeviceCMYK), converted without colour management.
   * Refused with `pdfA`, whose output intent is sRGB, as are CMYK colours on their own (adr/0130).
   */
  color?: 'rgb' | 'cmyk';
}

export interface PdfWriter {
  /** Writes one page. A list that cannot be drawn is rejected before anything is written. */
  addPage(page: DisplayList): Promise<void>;
  finish(): Promise<void>;
}

// Objects written at the end, with numbers reserved so pages can point at them.
const CATALOG = 1;
const PAGES = 2;
const RESOURCES = 3;

/** The room for crop marks outside the bleed: a gap and a mark, with some white beyond it. */
const MARK_ROOM = 18;
const MARK_GAP = 3;
const MARK_LENGTH = 12;
const REGISTRATION = 'CSAll';

/**
 * Lines at each corner of the trim box, from just outside the bleed outwards, in the registration
 * colour. They are artifacts: not part of what the page says.
 */
function cropMarks(width: number, height: number, bleed: number, tagged: boolean): string {
  const from = bleed + MARK_GAP;
  const to = from + MARK_LENGTH;
  const lines: string[] = [];
  for (const x of [0, width]) {
    for (const y of [0, height]) {
      const sx = x === 0 ? -1 : 1;
      const sy = y === 0 ? -1 : 1;
      // Across the corner's side: a horizontal line level with the edge, and a vertical one.
      lines.push(
        `${formatNumber(x + sx * from)} ${formatNumber(y)} m ${formatNumber(x + sx * to)} ${formatNumber(y)} l`,
      );
      lines.push(
        `${formatNumber(x)} ${formatNumber(y + sy * from)} m ${formatNumber(x)} ${formatNumber(y + sy * to)} l`,
      );
    }
  }
  const body = `q /${REGISTRATION} CS 1 SCN 0.25 w 0 J\n${lines.join('\n')}\nS Q\n`;
  return tagged ? `/Artifact BMC\n${body}EMC\n` : body;
}
// The comment of high bytes marks the file as binary.
const HEADER = Uint8Array.from([
  ...new TextEncoder().encode('%PDF-1.7\n%'),
  0xe2,
  0xe3,
  0xcf,
  0xd3,
  0x0a,
]);
// xref offsets have ten digits.
const MAX_OFFSET = 9_999_999_999;

const reference = (id: number) => `${id} 0 R`;

export function createPdfWriter(sink: PdfSink, resources: PdfResources): PdfWriter {
  const fonts = new Map<string, FontSlot & { data: Uint8Array }>();
  for (const { id, data } of resources.fonts) {
    if (fonts.has(id)) throw new PdfError(`duplicate font: ${id}`);
    fonts.set(id, { name: `F${fonts.size}`, info: parseFont(data), data });
  }

  const images = new Map<string, { name: string; data: Uint8Array }>();
  for (const { id, data } of resources.images ?? []) {
    if (images.has(id)) throw new PdfError(`duplicate image: ${id}`);
    images.set(id, { name: `Im${images.size}`, data });
  }
  const imageNames = new Map([...images].map(([id, { name }]) => [id, name]));
  // The pages of other files: read and copied now, so that a file that cannot be used fails before anything is
  // written. They are numbered and written when a page first shows them.
  const embedder = createEmbedder();
  const sources = new Map<string, { name: string; embedded: EmbeddedPage }>();
  const documents = new Map<Uint8Array, PdfDocument>();
  for (const { id, data, page } of resources.pdfPages ?? []) {
    if (sources.has(id)) throw new PdfError(`duplicate PDF page: ${id}`);
    let doc = documents.get(data);
    if (!doc) {
      doc = parsePdf(data);
      documents.set(data, doc);
    }
    sources.set(id, {
      name: `Fm${sources.size}`,
      embedded: embedder.embed(id, doc, doc.page(page)),
    });
  }
  const pageSlots = new Map(
    [...sources].map(([id, { name, embedded }]) => [
      id,
      { name, width: embedded.width, height: embedded.height },
    ]),
  );
  // The form of each page written, and the number each copied object has been given.
  const forms = new Map<string, number>();
  const numbered = new Map<number, number>();
  // The object of each image written, by resource name, and by the hash of its file.
  const written = new Map<string, number>();
  const byHash = new Map<string, number>();
  const hashes = new WeakMap<Uint8Array, string>();
  // By name, which is made from the number as written, so that two never share one.
  const opacities = new Map<string, string>();
  // Shading patterns by definition, named in the order of first use.
  const patterns = new Map<string, string>();

  const tagged = resources.tagged !== false;
  const structure = createStructure();

  // Checked at the start, so that nothing is written before a bad value is found.
  checkAttachments(resources.attachments);
  checkOutline(resources.outline);
  const outline = [...(resources.outline ?? [])];
  // A copy of the list, which is checked again at the end: the caller may change what it holds.
  const attachments = [...(resources.attachments ?? [])];
  const metadata: CheckedMetadata = checkMetadata(resources.metadata);
  if (resources.encryption) checkEncryption(resources.encryption);
  const pdfA = resources.pdfA;
  const space = resources.color ?? 'rgb';
  if (space !== 'rgb' && space !== 'cmyk') throw new PdfError(`unknown colour output: ${space}`);
  if (space === 'cmyk' && pdfA !== undefined) {
    throw new PdfError('PDF/A here has an sRGB output intent, so CMYK output is refused');
  }
  if (pdfA !== undefined) {
    if (pdfA !== '2b' && pdfA !== '3b') throw new PdfError(`unknown PDF/A level: ${pdfA}`);
    if (resources.encryption) throw new PdfError('a PDF/A file cannot be encrypted');
    if ((resources.pdfPages ?? []).length > 0) {
      throw new PdfError('pages of other PDFs cannot be checked for PDF/A');
    }
    if (pdfA === '2b' && attachments.length > 0) {
      throw new PdfError('PDF/A-2b carries no attachments: use 3b');
    }
  }
  const pdfUA = resources.pdfUA;
  if (pdfUA !== undefined) {
    if (pdfUA !== '1') throw new PdfError(`unknown PDF/UA part: ${pdfUA}`);
    if (!tagged) throw new PdfError('a PDF/UA file must be tagged');
    if (metadata.title === undefined) throw new PdfError('a PDF/UA file needs a title');
    if (metadata.language === undefined) throw new PdfError('a PDF/UA file needs a language');
  }
  const invoice = resources.invoice;
  if (invoice !== undefined) {
    if (!(INVOICE_LEVELS as readonly string[]).includes(invoice)) {
      throw new PdfError(`unknown e-invoice profile: ${invoice}`);
    }
    if (pdfA !== '3b') throw new PdfError('an e-invoice is a PDF/A-3b file');
    const name = invoiceFileName(invoice);
    const xml = attachments.find((file) => file.name === name);
    if (!xml) throw new PdfError(`an e-invoice carries its XML as ${name}`);
    if (xml.mime !== 'text/xml') throw new PdfError(`${name} is attached as text/xml`);
    if (!['Alternative', 'Data', 'Source'].includes(xml.relationship ?? '')) {
      throw new PdfError(`${name} stands to the document as Alternative, Data or Source`);
    }
  }
  // Made on the first write: the keys come from the platform's random source, or the seed.
  const given = resources.encryption;
  let encryptor: Promise<Encryptor> | undefined;

  const used = new Map<string, FontUse>();
  const pages: number[] = [];
  // Where links lead, by the hex of their names, and the names that links asked for.
  const destinations = new Map<string, string>();
  const asked = new Set<string>();
  const offsets: number[] = [];
  const digests: Uint8Array[] = [];
  let nextId = RESOURCES + 1;
  // Form fields (adr/0176): their widgets, unique names, Helvetica once used, and whether a reader
  // must draw a value itself.
  const fields: number[] = [];
  const nameField = fieldNamer();
  let helvetica: number | undefined;
  let needsAppearances = false;
  // Whether a page has crop marks, which need the registration colour.
  let registration = false;
  // The layers any page uses, and their optional content groups once written (adr/0180).
  const layersUsed = new Set<Layer>();
  const layerGroups = new Map<Layer, number>();
  let length = 0;
  let state: 'ready' | 'busy' | 'finished' | 'failed' = 'ready';

  async function emit(chunk: Uint8Array): Promise<void> {
    // Taken before the sink runs, because the sink may take over the buffer.
    digests.push(await sha256(chunk));
    length += chunk.length;
    await sink(chunk);
  }

  async function writeObject(id: number, body: ObjectBody, plain = false): Promise<void> {
    if (length === 0) await emit(HEADER.slice());
    if (length > MAX_OFFSET) throw new PdfError('document is too large');
    let written = body;
    if (given && !plain) {
      encryptor ??= createEncryptor(given);
      written = await encryptBody(body, await encryptor);
    }
    offsets[id] = length;
    for (const chunk of encodeObject(id, written)) await emit(chunk);
  }

  async function run(task: () => Promise<void>, after: 'ready' | 'finished'): Promise<void> {
    state = 'busy';
    try {
      await task();
      state = after;
    } catch (error) {
      // Part of the file may be written, so the document cannot be completed.
      state = 'failed';
      throw error;
    }
  }

  function assertReady(): void {
    if (state === 'busy') throw new PdfError('another write is in progress');
    if (state !== 'ready') throw new PdfError(`the writer has ${state}`);
  }

  return {
    async addPage(page) {
      assertReady();
      // Everything that can reject the page happens before the first byte.
      const pagePatterns = new Map(patterns);
      const drawn = pageContent(
        page,
        fonts,
        used,
        imageNames,
        tagged ? recordTags(structure.room()) : undefined,
        pageSlots,
        pagePatterns,
        space,
      );
      // PDF/A and PDF/UA forbid the automatic print and view states that make a layer (ISO 19005-2,
      // 6.9; ISO 14289-1, 7.10).
      if (drawn.layers.size > 0 && (pdfA !== undefined || resources.pdfUA !== undefined)) {
        throw new PdfError('PDF/A and PDF/UA cannot hold print-only or screen-only content');
      }
      for (const layer of drawn.layers) layersUsed.add(layer);
      if (drawn.cmyk && pdfA !== undefined) {
        throw new PdfError('PDF/A here has an sRGB output intent, so CMYK colours are refused');
      }
      if (drawn.tagged) structure.check(drawn.tagged);
      const { content, used: pageUse, annotations } = drawn;
      const here = new Set(drawn.anchors.map(({ name }) => name));
      if (here.size < drawn.anchors.length || [...here].some((name) => destinations.has(name))) {
        throw new PdfError('two places have the same destination name');
      }
      const { width, height } = page.pageSize;
      // Without bleed, what is cut, what is shown and what is printed are all the page. Bleed and marks lie
      // outside it, at negative coordinates too, so the page keeps its own (adr/0129).
      const box = (out: number) =>
        `[${[-out, -out, width + out, height + out].map(formatNumber).join(' ')}]`;
      const bleed = page.print?.bleed ?? 0;
      const sheet = bleed + (page.print?.marks === 'crop' ? MARK_ROOM : 0);
      const boxes = `/MediaBox ${box(sheet)} /CropBox ${box(sheet)} /BleedBox ${box(bleed)} /TrimBox ${box(0)}`;
      if (page.print?.marks === 'crop') registration = true;
      // Images are read here, so that a damaged one also rejects the page before its first byte.
      // Busy from here on, as reading them takes turns with whatever else is called.
      state = 'busy';
      const fresh: { name: string; hash: string; objects: ReturnType<typeof imageObjects> }[] = [];
      const first = new Map<string, number>();
      let next = nextId;
      // In CMYK output an RGB JPEG is decoded to be converted; the decoder loads only then.
      let decodeJpeg: ((data: Uint8Array) => Uint8Array) | undefined;
      const prepare = async () => {
        const jpeg = drawn.shown.some((id) => {
          const found = images.get(id);
          return found !== undefined && imageInfo(found.data).format === 'jpeg';
        });
        if (space === 'cmyk' && jpeg) decodeJpeg = await jpegDecoder();
        for (const id of drawn.shown) {
          const { name, data } = images.get(id) as { name: string; data: Uint8Array };
          if (written.has(name)) continue;
          let hash = hashes.get(data);
          if (hash === undefined) {
            hash = [...(await sha256(new Uint8Array(data)))].map(hexByte).join('');
            hashes.set(data, hash);
          }
          // The same file under another ID is held once.
          const same = byHash.get(hash) ?? first.get(hash);
          if (same !== undefined) {
            fresh.push({ name, hash, objects: [] });
            continue;
          }
          const at = next;
          let objects: ReturnType<typeof imageObjects>;
          try {
            if (pdfA !== undefined && imageInfo(data).channels === 4) {
              throw new PdfError(
                'PDF/A here has an sRGB output intent, so CMYK pictures are refused',
              );
            }
            objects = imageObjects(data, (i) => reference(at + i), space, decodeJpeg);
          } catch (error) {
            // Says which of the images it was, apart from the message.
            if (error instanceof ImageError) error.image = id;
            throw error;
          }
          first.set(hash, at);
          fresh.push({ name, hash, objects });
          next += objects.length;
        }
      };
      const freshPages: {
        id: string;
        form: number;
        objects: { id: number; body: ObjectBody }[];
      }[] = [];
      let pending: ReadonlyMap<number, number> = numbered;
      const preparePages = () => {
        for (const id of drawn.shownPages) {
          if (forms.has(id) || freshPages.some((page) => page.id === id)) continue;
          const { embedded } = sources.get(id) as NonNullable<ReturnType<typeof sources.get>>;
          const made = embedder.number(embedded.slots, pending, next);
          pending = made.ids;
          next += made.objects.length;
          freshPages.push({
            id,
            form: made.ids.get(embedded.form) as number,
            objects: made.objects,
          });
        }
      };
      try {
        await prepare();
        preparePages();
      } catch (error) {
        // Nothing has been written, so the writer can go on.
        state = 'ready';
        throw error;
      }
      await run(async () => {
        for (const { name, hash, objects } of fresh) {
          const same = byHash.get(hash);
          if (objects.length === 0) {
            written.set(name, same as number);
            continue;
          }
          written.set(name, nextId);
          byHash.set(hash, nextId);
          for (const body of objects) await writeObject(nextId++, body);
        }
        for (const { id, form, objects } of freshPages) {
          for (const { id: at, body } of objects) {
            if (at !== nextId) throw new PdfError('the objects of a copied page are out of order');
            await writeObject(nextId++, body);
          }
          forms.set(id, form);
        }
        for (const [slot, at] of pending) numbered.set(slot, at);
        for (const value of drawn.opacities) opacities.set(opacityName(value), formatNumber(value));
        for (const [definition, name] of pagePatterns) patterns.set(definition, name);
        for (const [id, use] of pageUse) {
          const total = used.get(id);
          if (!total) {
            used.set(id, use);
            continue;
          }
          for (const glyph of use.glyphs) total.glyphs.add(glyph);
          // `use.unicode` only holds glyphs that had no entry yet.
          for (const [glyph, text] of use.unicode) total.unicode.set(glyph, text);
          for (const [glyph, text] of use.fallback) {
            if (!total.fallback.has(glyph)) total.fallback.set(glyph, text);
          }
        }
        const contentId = nextId++;
        const pageId = nextId++;
        const marks = page.print?.marks === 'crop' ? cropMarks(width, height, bleed, tagged) : '';
        await writeObject(contentId, {
          dict: '',
          stream: new TextEncoder().encode(content + marks),
        });
        const links = annotations.map((_, i) => nextId + i);
        nextId += links.length;
        // Pages and their tagged links take keys of the parent tree (adr/0174).
        const keys = drawn.tagged
          ? structure.add(drawn.tagged, { id: pageId, annotations: links })
          : undefined;
        // Radio buttons with one name on a page are one group: a field whose kids they are (adr/0231).
        const groups = new Map<string, { id: number; field: FormFieldSpec; kids: number[] }>();
        for (const [i, entry] of annotations.entries()) {
          const key = keys?.annotations.get(i);
          const parent = key !== undefined ? ` /StructParent ${key}` : '';
          if (typeof entry === 'string') {
            await writeObject(links[i] as number, { dict: `${entry}${parent}` });
            continue;
          }
          if (helvetica === undefined) {
            helvetica = nextId++;
            await writeObject(helvetica, { dict: HELVETICA_FONT });
          }
          if (entry.field.kind === 'radio') {
            let group = groups.get(entry.field.name);
            if (!group) {
              group = { id: nextId++, field: entry.field, kids: [] };
              groups.set(entry.field.name, group);
            }
            const made = radioWidget(entry, group.id, pageId, () => nextId++);
            for (const { id, body } of made.streams) await writeObject(id, body);
            await writeObject(links[i] as number, { dict: `${made.dict}${parent}` });
            group.kids.push(links[i] as number);
            continue;
          }
          const made = fieldObjects(
            entry,
            nameField(entry.field.name),
            pageId,
            RESOURCES,
            () => nextId++,
            pdfA !== undefined,
          );
          for (const { id, body } of made.streams) await writeObject(id, body);
          await writeObject(links[i] as number, { dict: `${made.dict}${parent}` });
          fields.push(links[i] as number);
          if (made.needsAppearance) needsAppearances = true;
        }
        for (const { id, field, kids } of groups.values()) {
          await writeObject(id, { dict: radioGroup(field, nameField(field.name), kids) });
          fields.push(id);
        }
        const annots = links.length > 0 ? ` /Annots [${links.map(reference).join(' ')}]` : '';
        // Where the page's marked content leads, and that its links are read in that order.
        const structured = keys ? ` /StructParents ${keys.key} /Tabs /S` : '';
        await writeObject(pageId, {
          dict: `/Type /Page /Parent ${reference(PAGES)} ${boxes} /Resources ${reference(RESOURCES)} /Contents ${reference(contentId)}${annots}${structured}`,
        });
        pages.push(pageId);
        for (const { name, x, y } of drawn.anchors) {
          // The zoom stays as the reader has it.
          const place = `[${reference(pageId)} /XYZ ${formatNumber(x)} ${formatNumber(y)} null]`;
          destinations.set(name, place);
        }
        for (const name of drawn.wanted) asked.add(name);
      }, 'ready');
    },

    async finish() {
      assertReady();
      if (pages.length === 0) throw new PdfError('the document has no pages');
      checkAttachments(attachments);
      if ([...asked].some((name) => !destinations.has(name))) {
        throw new PdfError('a link leads to a destination that no page has');
      }
      await run(async () => {
        const entries: string[] = [];
        // Resource order, not first use, so object numbers are stable.
        for (const [id, font] of fonts) {
          const use = used.get(id);
          if (!use) continue;
          const first = nextId;
          const objects = await fontObjects(resources.subsetter, { ...font, ...use }, (i) =>
            reference(first + i),
          );
          for (const body of objects) await writeObject(nextId++, body);
          entries.push(`/${font.name} ${reference(first)}`);
        }
        let resourceDict = `/Font << ${entries.join(' ')} >>`;
        if (written.size > 0 || forms.size > 0) {
          // In the order the images and pages were given, like fonts.
          const shown = [...images.values()].flatMap(({ name }) => {
            const id = written.get(name);
            return id === undefined ? [] : [`/${name} ${reference(id)}`];
          });
          for (const [id, { name }] of sources) {
            const form = forms.get(id);
            if (form !== undefined) shown.push(`/${name} ${reference(form)}`);
          }
          resourceDict += ` /XObject << ${shown.join(' ')} >>`;
        }
        if (opacities.size > 0) {
          const states = [...opacities]
            .sort(([, a], [, b]) => Number(a) - Number(b))
            .map(([name, alpha]) => `/${name} << /ca ${alpha} /CA ${alpha} >>`);
          resourceDict += ` /ExtGState << ${states.join(' ')} >>`;
        }
        if (patterns.size > 0) {
          const named = [...patterns].map(([definition, name]) => `/${name} ${definition}`);
          resourceDict += ` /Pattern << ${named.join(' ')} >>`;
        }
        // Crop marks print on every plate (adr/0129); gray stands in for them on screen.
        if (registration) {
          resourceDict += ` /ColorSpace << /${REGISTRATION} [/Separation /All /DeviceGray << /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [0] /N 1 >>] >>`;
        }
        if (layersUsed.size > 0) {
          const named: string[] = [];
          for (const layer of LAYERS) {
            if (!layersUsed.has(layer)) continue;
            const id = nextId++;
            layerGroups.set(layer, id);
            const print = layer === 'print';
            await writeObject(id, {
              dict: `/Type /OCG /Name ${textString(print ? 'Print only' : 'Screen only')} /Usage << /Print << /PrintState /${print ? 'ON' : 'OFF'} >> /View << /ViewState /${print ? 'OFF' : 'ON'} >> >>`,
            });
            named.push(`/${layerName(layer)} ${reference(id)}`);
          }
          resourceDict += ` /Properties << ${named.join(' ')} >>`;
        }
        await writeObject(RESOURCES, { dict: resourceDict });
        await writeObject(PAGES, {
          dict: `/Type /Pages /Count ${pages.length} /Kids [${pages.map(reference).join(' ')}]`,
        });
        const trees: string[] = [];
        if (destinations.size > 0) {
          // One leaf of a name tree, its keys in the order of their bytes.
          const sorted = [...destinations].sort(([a], [b]) => (a < b ? -1 : 1));
          const list = sorted.map(([name, place]) => `<${name}> ${place}`).join(' ');
          trees.push(`/Dests ${reference(nextId)}`);
          await writeObject(nextId++, { dict: `/Names [${list}]` });
        }
        // Each file, then the specification that names it; both are listed from the catalog.
        const specifications: { name: string; id: number }[] = [];
        for (const attachment of attachments) {
          const file = nextId++;
          const objects = attachmentObjects(attachment, file);
          await writeObject(file, objects.stream);
          const id = nextId++;
          await writeObject(id, objects.specification);
          specifications.push({ name: attachment.name, id });
        }
        if (specifications.length > 0) {
          // Sorted by the bytes of the names as they are written: by their hex digits alone, as `>`
          // would put a name after those it begins.
          const keyed = specifications.map(({ name, id }) => ({
            sort: utf16Hex(name),
            key: textString(name),
            id,
          }));
          keyed.sort((a, b) => (a.sort < b.sort ? -1 : 1));
          const list = keyed.map(({ key, id }) => `${key} ${reference(id)}`).join(' ');
          trees.push(`/EmbeddedFiles ${reference(nextId)}`);
          await writeObject(nextId++, { dict: `/Names [${list}]` });
        }
        const names = trees.length > 0 ? ` /Names << ${trees.join(' ')} >>` : '';
        const associated =
          specifications.length > 0
            ? ` /AF [${specifications.map(({ id }) => reference(id)).join(' ')}]`
            : '';
        const info = nextId++;
        await writeObject(info, infoDictionary(metadata));
        const xmp = nextId++;
        await writeObject(xmp, xmpPacket(metadata, { pdfA, pdfUA, invoice }));
        let intent = '';
        if (pdfA !== undefined) {
          const profile = nextId++;
          await writeObject(profile, { dict: '/N 3', stream: srgbProfile() });
          const name = '<735247422049454336313936362D322E31>';
          intent = `/OutputIntents [<< /Type /OutputIntent /S /GTS_PDFA1 /OutputConditionIdentifier ${name} /Info ${name} /DestOutputProfile ${reference(profile)} >>]`;
        }
        // The tree, written from here on, which the catalog names.
        const treeAt = nextId;
        if (tagged) {
          nextId += structure.count();
          await structure.write(treeAt, (id, dict) => writeObject(id, { dict }));
        }
        // The outline, which the catalog names, and the places its items lead to.
        let outlineAt: number | undefined;
        if (outline.length > 0) {
          for (const { destination } of outline) {
            if (!destinations.has(nameHex(destination))) {
              throw new PdfError('an outline item leads to a destination that no page has');
            }
          }
          outlineAt = nextId;
          const bodies = outlineObjects(
            outline,
            outlineAt,
            (destination) => destinations.get(nameHex(destination)) as string,
          );
          nextId += bodies.length;
          for (const [i, dict] of bodies.entries()) await writeObject(outlineAt + i, { dict });
        }
        const catalog = [
          '/Type /Catalog',
          `/Pages ${reference(PAGES)}`,
          ...(outlineAt !== undefined
            ? [`/Outlines ${reference(outlineAt)} /PageMode /UseOutlines`]
            : []),
          `/Metadata ${reference(xmp)}`,
          ...(fields.length > 0
            ? [
                `/AcroForm << /Fields [${fields.map(reference).join(' ')}] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv ${reference(helvetica as number)} >> >>${needsAppearances ? ' /NeedAppearances true' : ''} >>`,
              ]
            : []),
          ...(intent ? [intent] : []),
          ...(layerGroups.size > 0 ? [optionalContent(layerGroups)] : []),
          ...(tagged ? [`/StructTreeRoot ${reference(treeAt)} /MarkInfo << /Marked true >>`] : []),
          ...(metadata.language !== undefined ? [`/Lang ${textString(metadata.language)}`] : []),
          // Print at the size on the page, and show the title where the reader has a title bar.
          `/ViewerPreferences << /PrintScaling /None${metadata.title !== undefined ? ' /DisplayDocTitle true' : ''} >>`,
          // AESV3 in a 1.7 file: Adobe's extension level 8 (adr/0122).
          ...(given ? ['/Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 8 >> >>'] : []),
        ].join(' ');
        await writeObject(CATALOG, { dict: `${catalog}${names}${associated}` });
        let encrypt = '';
        if (given) {
          encryptor ??= createEncryptor(given);
          const at = nextId++;
          await writeObject(at, { dict: (await encryptor).dict }, true);
          encrypt = ` /Encrypt ${reference(at)}`;
        }

        // The file ID is the hash of the chunk hashes, so the file is never held in memory.
        const all = new Uint8Array(digests.length * 32);
        for (const [i, digest] of digests.entries()) all.set(digest, i * 32);
        const fileId = [...(await sha256(all)).subarray(0, 16)].map(hexByte).join('');

        const table = Array.from(
          { length: nextId - 1 },
          (_, i) => `${String(offsets[i + 1]).padStart(10, '0')} 00000 n \n`,
        );
        const xref = `xref\n0 ${nextId}\n0000000000 65535 f \n${table.join('')}`;
        const trailer = `trailer\n<< /Size ${nextId} /Root ${reference(CATALOG)} /Info ${reference(info)}${encrypt} /ID [<${fileId}> <${fileId}>] >>\n`;
        await emit(new TextEncoder().encode(`${xref}${trailer}startxref\n${length}\n%%EOF\n`));
      }, 'finished');
    },
  };
}

/** An object with its strings and stream encrypted; the stream is compressed first, as it would be. */
async function encryptBody(body: ObjectBody, encryptor: Encryptor): Promise<ObjectBody> {
  const dict = await encryptStrings(body.dict, encryptor);
  if (!body.stream) return { dict };
  const data = body.filter ? body.stream : compressed(body.stream);
  return { dict, stream: await encryptor.encrypt(data), filter: body.filter ?? 'FlateDecode' };
}

/** RGB samples of a JPEG, within the image limits (adr/0046, adr/0130). */
async function jpegDecoder(): Promise<(data: Uint8Array) => Uint8Array> {
  const { default: decode } = await import('jpeg-js/lib/decoder.js');
  return (data) => {
    let decoded: Uint8Array;
    try {
      decoded = decode(data, {
        useTArray: true,
        formatAsRGBA: false,
        maxResolutionInMP: MOST_PIXELS / 1_000_000,
        maxMemoryUsageInMB: 1024,
      }).data;
    } catch {
      throw new ImageError('corrupt', 'a JPEG could not be decoded');
    }
    return decoded;
  };
}

/**
 * The layers' optional content: print-only content is off on screen and on when printed, and
 * screen-only content the other way round, by each group's usage (adr/0180).
 */
function optionalContent(groups: ReadonlyMap<Layer, number>): string {
  const all = [...groups.values()].map(reference).join(' ');
  const print = groups.get('print');
  const off = print === undefined ? '' : ` /OFF [${reference(print)}]`;
  const as = `/AS [<< /Event /View /OCGs [${all}] /Category [/View] >> << /Event /Print /OCGs [${all}] /Category [/Print] >>]`;
  return `/OCProperties << /OCGs [${all}] /D << /Name ${textString('Layers')} /Order [${all}]${off} ${as} >> >>`;
}
