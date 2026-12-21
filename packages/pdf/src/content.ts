// Turns display commands into page operators. It converts coordinates and never moves anything.
import {
  type Color,
  type DisplayList,
  type FormFieldSpec,
  type GlyphRun,
  type Layer,
  type Paint,
  type PathData,
  type Stroke,
  toCmyk,
  toRgb,
} from '@pageloom/display-list';
import { checkDisplayList, checkGlyph, glyphTexts, solidColor } from './check';
import { PdfError } from './error';
import { glyphWidth } from './font/embed';
import type { FontInfo } from './font/sfnt';
import { textString } from './metadata';
import type { PageTags, TagRecorder } from './structure';
import { formatName, formatNumber, hex16, hexByte, utf16Hex } from './syntax';

export interface FontSlot {
  name: string;
  info: FontInfo;
}

/** A form field of a page: its rectangle in PDF space (left, bottom, right, top) and settings. */
export interface PageField {
  rect: [number, number, number, number];
  field: FormFieldSpec;
  /** The operators that show its starting value, in page space. */
  shown?: string;
}

export interface FontUse {
  glyphs: Set<number>;
  /** Text of glyphs that stand for it alone: the ToUnicode map. The first one wins. */
  unicode: Map<number, string>;
  /** Cluster text for the first glyph of a longer cluster, if it never appears alone. */
  fallback: Map<number, string>;
}

// Soft hyphens, joiners, direction controls and variation selectors.
const INVISIBLE: readonly (readonly [number, number])[] = [
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe0fff],
];

function hasInvisible(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return INVISIBLE.some(([from, to]) => code >= from && code <= to);
  });
}

const numbers = (...values: number[]) => values.map(formatNumber).join(' ');

function pathOperators({ segments }: PathData, height: number): string {
  return segments
    .map((segment) => {
      switch (segment[0]) {
        case 'M':
          return `${numbers(segment[1], height - segment[2])} m\n`;
        case 'L':
          return `${numbers(segment[1], height - segment[2])} l\n`;
        case 'C': {
          const [, x1, y1, x2, y2, x, y] = segment;
          return `${numbers(x1, height - y1, x2, height - y2, x, height - y)} c\n`;
        }
        default:
          return 'h\n';
      }
    })
    .join('');
}

const CAPS = { butt: 0, round: 1, square: 2 };
const JOINS = { miter: 0, round: 1, bevel: 2 };

/** The colour operator for a fill (`rg`, `k`) or a stroke (`RG`, `K`), by how many parts it has. */
const colorOperator = (color: Color, stroke: boolean) => {
  const operator = color.length === 4 ? 'k' : 'rg';
  return `${numbers(...color)} ${stroke ? operator.toUpperCase() : operator}`;
};

function strokeOperators(
  { paint, width, dash = [], cap = 'butt', join = 'miter' }: Stroke,
  ink: (color: Color) => Color,
) {
  const state = `${numbers(width)} w ${CAPS[cap]} J ${JOINS[join]} j [${numbers(...dash)}] 0 d`;
  return `${colorOperator(ink(solidColor(paint)), true)}\n${state}\n`;
}

/** A string's UTF-8 bytes in hex, which sort as the bytes do. */
export const nameHex = (text: string) =>
  Array.from(new TextEncoder().encode(text), hexByte).join('');

/**
 * A gradient as a shading pattern in page space, which the content stream also draws in: points are
 * turned upside down like every other coordinate. Stops before the first and after the last colour
 * repeat their colour, as `Extend` does past the ends.
 */
export function shadingPattern(
  paint: Exclude<Paint, { kind: 'solid' }>,
  height: number,
  ink: (color: Color) => Color = (color) => color,
): string {
  // One colour space for the whole gradient: CMYK if any stop is in it (adr/0130).
  const inCmyk = paint.stops.some((stop) => ink(stop.color).length === 4);
  const stops = paint.stops.map((stop) => {
    const color = ink(stop.color);
    return { ...stop, color: inCmyk ? toCmyk(color) : toRgb(color) };
  });
  const first = stops[0] as (typeof stops)[number];
  const last = stops[stops.length - 1] as (typeof stops)[number];
  if (first.at > 0) stops.unshift({ ...first, at: 0 });
  if (last.at < 1) stops.push({ ...last, at: 1 });
  const colour = (stop: (typeof stops)[number]) => `[${numbers(...stop.color)}]`;
  const pieces = stops.slice(1).map((stop, i) => {
    const start = stops[i] as (typeof stops)[number];
    return `<< /FunctionType 2 /Domain [0 1] /C0 ${colour(start)} /C1 ${colour(stop)} /N 1 >>`;
  });
  const fn =
    pieces.length === 1
      ? (pieces[0] as string)
      : `<< /FunctionType 3 /Domain [0 1] /Functions [${pieces.join(' ')}] /Bounds [${numbers(
          ...stops.slice(1, -1).map((stop) => stop.at),
        )}] /Encode [${pieces.map(() => '0 1').join(' ')}] >>`;
  const coords =
    paint.kind === 'linear'
      ? `/ShadingType 2 /Coords [${numbers(paint.from.x, height - paint.from.y, paint.to.x, height - paint.to.y)}]`
      : `/ShadingType 3 /Coords [${numbers(paint.center.x, height - paint.center.y, 0, paint.center.x, height - paint.center.y, paint.radius)}]`;
  return `<< /PatternType 2 /Shading << ${coords} /ColorSpace /Device${inCmyk ? 'CMYK' : 'RGB'} /Function ${fn} /Extend [true true] >> >>`;
}

/** The name of the graphics state that sets an opacity, which is made from the value. */
export const opacityName = (value: number) => `A${formatNumber(value).replace('.', '_')}`;

/** The resource name of a layer's optional content group (adr/0180). */
export const layerName = (layer: Layer) => (layer === 'print' ? 'OCprint' : 'OCscreen');

/** `known` is the use of each font on earlier pages; it is not changed. */
export function pageContent(
  list: DisplayList,
  fonts: ReadonlyMap<string, FontSlot>,
  known: ReadonlyMap<string, FontUse>,
  /** The resource name of each image the writer was given, by its ID. */
  images: ReadonlyMap<string, string> = new Map(),
  /** Without one, nothing is marked: the page is not tagged. */
  tags?: TagRecorder,
  /** The resource name and shown size of each PDF page the writer was given, by its ID. */
  pdfPages: ReadonlyMap<string, { name: string; width: number; height: number }> = new Map(),
  /** The resource name of each shading pattern, by its definition; new ones are added in order. */
  patterns: Map<string, string> = new Map(),
  /** `cmyk` turns every colour into inks, without colour management (adr/0130). */
  space: 'rgb' | 'cmyk' = 'rgb',
): {
  /** Whether a colour was written as CMYK. */
  cmyk: boolean;
  /** The layers the page uses. */
  layers: Set<Layer>;
  content: string;
  used: Map<string, FontUse>;
  /** Link dictionaries, and form fields, which the writer makes objects of (adr/0176). */
  annotations: (string | PageField)[];
  /** Places that links lead to, by name, and the names that links of this page lead to. */
  anchors: { name: string; x: number; y: number }[];
  wanted: string[];
  /** The images shown, by ID, in the order of their first use, and the opacities set. */
  shown: string[];
  /** The PDF pages shown, by ID, in the order of their first use. */
  shownPages: string[];
  opacities: number[];
  /** The tags of the page, if it is tagged. */
  tagged?: PageTags;
} {
  checkDisplayList(list);
  const { height } = list.pageSize;
  let cmyk = false;
  const layers = new Set<Layer>();
  const ink = (color: Color): Color => {
    const out = space === 'cmyk' ? toCmyk(color) : color;
    if (out.length === 4) cmyk = true;
    return out;
  };
  const used = new Map<string, FontUse>();
  let content = '';
  const annotations: (string | PageField)[] = [];
  const anchors: { name: string; x: number; y: number }[] = [];
  const wanted: string[] = [];
  const shownImages = new Set<string>();
  const shownPages = new Set<string>();
  const opacities = new Set<number>();
  // The opacity in effect, and those saved with the rest of the graphics state.
  let alpha = 1;
  const saved: number[] = [];

  const text = (run: GlyphRun) => {
    const font = fonts.get(run.fontId);
    if (!font) throw new PdfError(`unknown font: ${run.fontId}`);
    if (run.glyphs.length === 0) return;
    if (!font.info.embedding.allowed) {
      throw new PdfError(`font ${run.fontId} does not allow embedding`);
    }

    let use = used.get(run.fontId);
    if (!use) {
      use = { glyphs: new Set(), unicode: new Map(), fallback: new Map() };
      used.set(run.fontId, use);
    }
    content += `${colorOperator(ink(solidColor(run.color)), false)}\nBT\n/${font.name} ${formatNumber(run.size)} Tf\n`;

    // One TJ array per baseline. The pen follows the numbers as written, so rounding never adds up.
    const unit = Number(formatNumber(run.size)) / 1000;
    let baseline: string | undefined;
    let pen = 0;
    let shown: string[] = [];
    const flush = () => {
      if (shown.length > 0) content += `[${shown.join(' ')}] TJ\n`;
      shown = [];
    };
    // Whether the current cluster is wrapped in a span that states its text.
    let marked = false;
    const endMark = () => {
      if (!marked) return;
      flush();
      content += 'EMC\n';
      marked = false;
    };
    const texts = glyphTexts(run);
    // The text of the cluster the glyph belongs to.
    let current: string | undefined;
    for (const [index, id] of run.glyphs.entries()) {
      checkGlyph(run.fontId, id, font.info.glyphCount);
      const cluster = texts[index];
      if (cluster) current = cluster;
      else if (current !== undefined && !use.fallback.has(id)) {
        // A later glyph of a cluster, such as a piece of a tall bracket, is read through the span's
        // ActualText, but PDF/UA still wants a map entry for every glyph shown (adr/0174).
        const before = known.get(run.fontId)?.unicode.get(id) ?? use.unicode.get(id);
        // Its own part of the cluster is unknown: the text after the first character, as a mark
        // usually is, or the whole of a one-character cluster, as a piece of a bracket is.
        // Invisible characters, such as a joiner, are left out of it.
        const [first = '', ...rest] = [...current].filter((c) => !hasInvisible(c));
        const own = rest.length > 0 ? rest.join('') : first;
        if (before === undefined && own !== '') use.fallback.set(id, own);
      }
      if (cluster) {
        endMark();
        const hex = utf16Hex(cluster);
        // Text with invisible characters must not become what the glyph stands for elsewhere.
        const single = index + 1 === texts.length || texts[index + 1] !== undefined;
        const alone = single && !hasInvisible(cluster);
        const mapped = known.get(run.fontId)?.unicode.get(id) ?? use.unicode.get(id);
        if (alone && mapped === undefined) use.unicode.set(id, cluster);
        if (!alone && !use.fallback.has(id)) use.fallback.set(id, cluster);
        // One map entry per glyph cannot describe these, so the page states the text itself.
        if (!alone || (mapped !== undefined && mapped !== cluster)) {
          flush();
          content += `/Span << /ActualText <FEFF${hex}> >> BDC\n`;
          marked = true;
        }
      }
      const x = run.x[index] as number;
      const line = formatNumber(height - (run.y[index] as number));
      const at = formatNumber(x);
      if (line !== baseline) {
        flush();
        content += `1 0 0 1 ${at} ${line} Tm\n`;
        baseline = line;
        pen = Number(at);
      } else {
        const adjust = formatNumber((pen - x) / unit);
        if (adjust !== '0') {
          shown.push(adjust);
          pen -= Number(adjust) * unit;
        }
      }
      shown.push(`<${hex16(id)}>`);
      pen += glyphWidth(font.info, id) * unit;

      use.glyphs.add(id);
    }
    endMark();
    flush();
    content += 'ET\n';
  };

  /**
   * What a piece of content draws, marked as part of the element it is in, or as an artifact
   * where there is none.
   */
  const marked = (draw: () => void) => {
    if (!tags) return draw();
    const outer = content;
    content = '';
    draw();
    const body = content;
    content = outer;
    // Nothing drawn, nothing to mark.
    if (body === '') return;
    const leaf = tags.leaf();
    const open = leaf ? `${formatName(leaf.role)} << /MCID ${leaf.mcid} >> BDC` : '/Artifact BMC';
    content += `${open}\n${body}EMC\n`;
  };

  const paint = (path: PathData, fill: Paint | undefined, stroke: Stroke | undefined) => {
    const evenOdd = path.rule === 'evenodd' ? '*' : '';
    if (fill?.kind === 'solid') content += `${colorOperator(ink(solidColor(fill)), false)}\n`;
    else if (fill) {
      const definition = shadingPattern(fill, height, ink);
      let name = patterns.get(definition);
      if (name === undefined) {
        name = `G${patterns.size + 1}`;
        patterns.set(definition, name);
      }
      content += `/Pattern cs /${name} scn\n`;
    }
    // `B` keeps the stroke from blending with its own fill, which a canvas cannot do, so a
    // see-through shape is filled and then stroked.
    const apart = fill !== undefined && stroke !== undefined && alpha < 1;
    if (apart) content += `${pathOperators(path, height)}f${evenOdd}\n`;
    // The stroke settings must not reach later commands.
    if (stroke) content += `q\n${strokeOperators(stroke, ink)}`;
    const operator = !stroke ? `f${evenOdd}` : fill && !apart ? `B${evenOdd}` : 'S';
    content += `${pathOperators(path, height)}${operator}\n`;
    if (stroke) content += 'Q\n';
  };

  for (const command of list.commands) {
    if (command.op === 'beginTag') {
      tags?.open(command.role, command);
    } else if (command.op === 'endTag') tags?.close();
    else if (command.op === 'save') {
      saved.push(alpha);
      content += 'q\n';
    } else if (command.op === 'restore') {
      alpha = saved.pop() ?? 1;
      content += 'Q\n';
    } else if (command.op === 'transform') {
      // The list's matrix works with y downwards from the top; in the page's space it is F·M·F, where F
      // turns one into the other (x, height − y).
      const [a, b, c, d, e, f] = command.m;
      content += `${numbers(a, -b, -c, d, c * height + e, height - d * height - f)} cm\n`;
    } else if (command.op === 'clip') {
      const evenOdd = command.path.rule === 'evenodd' ? '*' : '';
      content += `${pathOperators(command.path, height)}W${evenOdd} n\n`;
    } else if (command.op === 'opacity') {
      alpha = command.value;
      opacities.add(command.value);
      content += `/${opacityName(command.value)} gs\n`;
    } else if (command.op === 'image') {
      const name = images.get(command.assetId);
      if (!name) throw new PdfError(`unknown image: ${command.assetId}`);
      shownImages.add(command.assetId);
      const { x, y, width: wide, height: high } = command;
      // An image is one unit square, which this stretches and places.
      marked(() => {
        content += `q\n${numbers(wide, 0, 0, high, x, height - y - high)} cm\n/${name} Do\nQ\n`;
      });
    } else if (command.op === 'pdfPage') {
      const slot = pdfPages.get(command.id);
      if (!slot) throw new PdfError(`unknown PDF page: ${command.id}`);
      shownPages.add(command.id);
      const { x, y, width: wide, height: high } = command;
      // The form is as large as the page is shown, so this scales it to the box.
      marked(() => {
        const place = numbers(wide / slot.width, 0, 0, high / slot.height, x, height - y - high);
        content += `q\n${place} cm\n/${slot.name} Do\nQ\n`;
      });
    } else if (command.op === 'text') {
      marked(() => text(command.run));
    } else if (command.op === 'path') {
      marked(() => paint(command.path, command.fill, command.stroke));
    } else if (command.op === 'beginLayer') {
      // Optional content, named in the page's resources (adr/0180).
      layers.add(command.layer);
      content += `/OC /${layerName(command.layer)} BDC\n`;
    } else if (command.op === 'endLayer') {
      content += 'EMC\n';
    } else if (command.op === 'anchor') {
      anchors.push({ name: nameHex(command.blockId), x: command.x, y: height - command.y });
    } else if (command.op === 'field') {
      const { x, y, width: wide, height: high } = command.rect;
      // A radio button is read as its group's label and the choice it stands for (adr/0231).
      const { field } = command;
      const choice = field.kind === 'radio' ? field.options?.[field.option ?? 0] : undefined;
      tags?.field(
        annotations.length,
        choice === undefined ? undefined : field.label ? `${field.label}: ${choice}` : choice,
      );
      // The starting value as the engine set it, drawn into the field's appearance, not the page.
      const page = content;
      content = '';
      for (const run of command.field.lines ?? []) text(run);
      const shown = content;
      content = page;
      annotations.push({
        rect: [x, height - y - high, x + wide, height - y],
        field: command.field,
        shown,
      });
    } else if (command.op === 'link') {
      const { x, y, width: wide, height: high } = command.rect;
      const area = numbers(x, height - y - high, x + wide, height - y);
      let action: string;
      // What a reader says of the link (PDF/UA): its visible text (adr/0233), else where it leads
      // (adr/0174).
      let said: string;
      if ('url' in command.target) {
        action = `/A << /S /URI /URI <${nameHex(command.target.url)}> >>`;
        said = command.target.url;
      } else {
        const name = nameHex(command.target.blockId);
        wanted.push(name);
        action = `/Dest <${name}>`;
        said = command.target.blockId;
      }
      if (command.text !== undefined && command.text.trim() !== '') said = command.text;
      // Tagged as a Link element in the element around it, which the writer joins to the tree.
      tags?.link(annotations.length);
      // No border: a link looks as its text does.
      annotations.push(
        `/Type /Annot /Subtype /Link /F 4 /Rect [${area}] /Border [0 0 0] /Contents ${textString(said)} ${action}`,
      );
    }
  }
  return {
    cmyk,
    layers,
    content,
    used,
    annotations,
    anchors,
    wanted,
    shown: [...shownImages],
    shownPages: [...shownPages],
    opacities: [...opacities],
    ...(tags && { tagged: tags.done() }),
  };
}
