// Word export (build item 7.x, adr/0217): a template filled with data as an editable .docx. The
// engine resolves the template (expansion, data, lists, captions, redaction) and lays it out once,
// for picture sizes and the page count; the blocks are then written as Word's own paragraphs and
// tables, so the text flows and can be edited. No clock: the same inputs give the same bytes.
import type { JsonValue, PageloomError, TemplateDocument } from '@pageloom/core';
import {
  type LaidOutDocument,
  type LayoutBox,
  layoutDocument,
  type RenderOptions,
} from '@pageloom/engine';
import { zipSync } from 'fflate';
import { blocksXml, type Picture, type Relationship, stylesXml, Writer } from './writer';
import { esc, NS, twips, XML_HEAD } from './xml';

export interface DocxResult {
  bytes: Uint8Array;
  /** Pages of the PDF the same inputs make, for billing like a PDF. */
  pages: number;
  /** What Word shows differently from the PDF, or leaves out. */
  warnings: PageloomError[];
}

export type DocxOptions = Omit<RenderOptions, 'keepResolved' | 'designCheck' | 'clock'> & {
  /** The title Word shows in the file's properties. */
  title?: string;
};

const REL_TYPES: Record<Relationship['type'], string> = {
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  header: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
};

function relsXml(rels: readonly Relationship[], extra = ''): string {
  const items = rels.map(
    (r) =>
      `<Relationship Id="${r.id}" Type="${REL_TYPES[r.type]}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`,
  );
  return `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${extra}${items.join('')}</Relationships>`;
}

/** The size each box was laid out at, by block ID: the first place it stands. */
function boxSizes(laid: LaidOutDocument): Map<string, { width: number; height: number }> {
  const found = new Map<string, { width: number; height: number }>();
  const visit = (box: LayoutBox) => {
    if (!found.has(box.id)) found.set(box.id, { width: box.width, height: box.height });
    for (const child of box.children) visit(child);
  };
  for (const page of laid.pages) {
    for (const { box } of page.content) visit(box);
    if (page.header) visit(page.header);
    if (page.footer) visit(page.footer);
  }
  return found;
}

// A fixed time for the zip entries, so the file is the same each time.
const MTIME = new Date(Date.UTC(1980, 0, 1));

export async function templateToDocx(
  input: unknown,
  data: JsonValue,
  options: DocxOptions,
): Promise<DocxResult> {
  const { title: _, ...render } = options;
  const laid = await layoutDocument(input, data, { ...render, keepResolved: true });
  // Checked by the layout: a template it cannot read is a RenderError before this line.
  const template = input as TemplateDocument;
  const resolved = laid.resolved;
  if (!resolved) throw new Error('docx: the engine gave no resolved sections');
  const sizes = boxSizes(laid);
  const pictureOf = (blockId: string): Picture | undefined => {
    const file = laid.images.find((image) => image.blockId === blockId);
    const size = sizes.get(blockId);
    return file && size ? { data: file.data, width: size.width, height: size.height } : undefined;
  };
  const shared = { media: new Map<Uint8Array, string>(), mediaCount: 0 };
  const files: Record<string, Uint8Array> = {};
  const text = (value: string) => new TextEncoder().encode(value);
  const warnings: PageloomError[] = [];
  const media = new Map<string, Uint8Array>();
  const body = new Writer(template, resolved.valuesOf, pictureOf, shared, 0);
  let parts = 0;
  let evenPages = false;
  const content: string[] = [];
  for (const [i, section] of resolved.sections.entries()) {
    const width = section.size.width - section.margins.left - section.margins.right;
    body.contentWidth = width;
    content.push(blocksXml(body, section.body));
    // Headers and footers are parts of their own.
    const refs: string[] = [];
    for (const kind of ['header', 'footer'] as const) {
      for (const [variant, blocks] of Object.entries(section[kind])) {
        if (!blocks) continue;
        if (variant === 'last') {
          warnings.push({
            code: 'render.word_export',
            message: `Word has no ${kind} for the last page; it is left out.`,
            path: `${section.id}.${kind}.last`,
            stage: 'render',
          });
          continue;
        }
        if (variant === 'even') evenPages = true;
        const part = new Writer(template, resolved.valuesOf, pictureOf, shared, width);
        const inner = blocksXml(part, blocks) || '<w:p/>';
        parts += 1;
        const name = `${kind}${parts}.xml`;
        const tag = kind === 'header' ? 'hdr' : 'ftr';
        files[`word/${name}`] = text(`${XML_HEAD}<w:${tag} ${NS}>${inner}</w:${tag}>`);
        files[`word/_rels/${name}.rels`] = text(relsXml(part.rels));
        for (const m of part.media) media.set(m.name, m.data);
        warnings.push(...part.warnings);
        const id = body.rel(kind, name);
        refs.push(`<w:${kind}Reference w:type="${variant}" r:id="${id}"/>`);
      }
    }
    const { width: w, height: h } = section.size;
    const m = section.margins;
    const first = refs.some((ref) => ref.includes('w:type="first"'));
    const sectPr =
      `<w:sectPr>${refs.join('')}<w:pgSz w:w="${twips(w)}" w:h="${twips(h)}"${w > h ? ' w:orient="landscape"' : ''}/>` +
      `<w:pgMar w:top="${twips(m.top)}" w:right="${twips(m.right)}" w:bottom="${twips(m.bottom)}" w:left="${twips(m.left)}" w:header="${twips(Math.min(36, m.top / 2))}" w:footer="${twips(Math.min(36, m.bottom / 2))}" w:gutter="0"/>` +
      `${first ? '<w:titlePg/>' : ''}</w:sectPr>`;
    const last = i === resolved.sections.length - 1;
    // A section ends with a paragraph that carries its settings; the last one's close the body.
    content.push(last ? sectPr : `<w:p><w:pPr>${sectPr}</w:pPr></w:p>`);
  }
  for (const m of body.media) media.set(m.name, m.data);
  warnings.push(...body.warnings);
  for (const [name, data] of media) files[`word/media/${name}`] = data;
  const { title } = options;
  files['word/document.xml'] = text(
    `${XML_HEAD}<w:document ${NS}><w:body>${content.join('')}</w:body></w:document>`,
  );
  files['word/styles.xml'] = text(stylesXml(template, XML_HEAD));
  files['word/settings.xml'] = text(
    `${XML_HEAD}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${evenPages ? '<w:evenAndOddHeaders/>' : ''}<w:updateFields w:val="true"/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  );
  files['word/_rels/document.xml.rels'] = text(
    relsXml(
      body.rels,
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>',
    ),
  );
  files['docProps/core.xml'] = text(
    `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${title ? `<dc:title>${esc(title)}</dc:title>` : ''}<dc:creator>Pageloom</dc:creator></cp:coreProperties>`,
  );
  files['_rels/.rels'] = text(
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '</Relationships>',
  );
  const overrides = Object.keys(files)
    .filter((name) => /^word\/(header|footer)\d+\.xml$/.test(name))
    .map(
      (name) =>
        `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name.includes('header') ? 'header' : 'footer'}+xml"/>`,
    );
  files['[Content_Types].xml'] = text(
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      `${overrides.join('')}</Types>`,
  );
  // [Content_Types].xml first, as some readers expect.
  const ordered: Record<string, [Uint8Array, { mtime: Date }]> = {};
  for (const name of [
    '[Content_Types].xml',
    ...Object.keys(files)
      .filter((n) => n !== '[Content_Types].xml')
      .sort(),
  ]) {
    ordered[name] = [files[name] as Uint8Array, { mtime: MTIME }];
  }
  return {
    bytes: zipSync(ordered, { level: 6 }),
    pages: laid.pages.length,
    warnings: [...laid.warnings, ...warnings],
  };
}
