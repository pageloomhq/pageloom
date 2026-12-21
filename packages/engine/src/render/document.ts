import type { CanvasItem, ImageWrap, PageItem, PageKind, Run, TableCell } from '@pageloom/core';
// The engine's entry points: template and data in, pages, display lists or a PDF out
// (docs/design/engine.md, "Pipeline").
import {
  type Block,
  ERROR_CODES,
  type ErrorCode,
  type FlowOptions,
  type JsonValue,
  lintTemplate,
  type PageloomError,
  redactTemplate,
  type Section,
  type Style,
  type TemplateDocument,
  translateTemplate,
  validateData,
  validateTemplate,
} from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import {
  BackgroundError,
  createPdfWriter,
  ImageError,
  type InvoiceLevel,
  type PdfAttachment,
  type PdfEncryption,
  type PdfMetadata,
  type PdfSink,
} from '@pageloom/pdf';
import { type DesignCheckOptions, designCheck } from '../check/design-check';
import { type BreakOpportunity, GROUP_BOX_TYPE, type LayoutBox } from '../contracts/layout';
import type {
  BreakDecision,
  KeepIgnored,
  Page,
  PageNumbers,
  PageVariants,
  RunningBox,
  RunningPage,
  RunningTitles,
  SectionSetup,
} from '../contracts/pagination';
import type {
  BlockPlugin,
  Constraints,
  LayoutContext,
  Measurement,
  PluginRegistry,
  StoredBlock,
  ValueReader,
} from '../contracts/plugin';
import type { PreparedResources, ResourceProvider } from '../contracts/resources';
import type { ResolvedStyle, TextBeside, TextService } from '../contracts/text';
import { drawPage, linkTargets } from '../draw/draw';
import { contentArea, createPaginator, pageMargins, variantFor } from '../paginate/paginator';
import { type Profile, resolveProfile } from '../profile';
import { blocksWithin } from '../resolve/blocks';
import { type Captioned, newCounters, numberCaptions } from '../resolve/captions';
import { fillContents } from '../resolve/contents';
import { branches, createExpansion, type HeldBy } from '../resolve/expand';
import { type DocumentFonts, loadFonts, type TextNeed } from '../resolve/fonts';
import { NOTE_SIZE, type Note, numberByPage, takeFootnotes } from '../resolve/footnotes';
import { checkFrames, inFrames } from '../resolve/frames';
import { numberLists } from '../resolve/lists';
import { loadMathFont } from '../resolve/math-font';
import { type OutlineEntry, outlineOf } from '../resolve/outline';
import { type PageGeometry, pageGeometry } from '../resolve/page';
import { indexBlocks, plain, REDACTED, referenceText } from '../resolve/refs';
import { replaceRuns } from '../resolve/runs';
import { resolveStyle } from '../resolve/style';
import { createValues, type Values } from '../resolve/values';
import { type CopiedFiles, copiedPages } from '../resources/copied-pages';
import { createDocumentImages } from '../resources/images';
import { backgroundId, createDocumentPdfPages } from '../resources/pdf-pages';
import { TextError } from '../text/error';
import type { FontCache } from '../text/font-cache';
import type { LayoutCache } from '../text/layout-cache';
import { createTextService } from '../text/service';
import { engineVersion } from '../version';
import { createDrawBudget } from './drawn';
import { RenderError, renderError } from './error';
import { createRepeatBudget } from './repeated';
import { buildReport, type RenderReport, type Stage } from './report';

export interface RenderOptions {
  plugins: PluginRegistry;
  resources: ResourceProvider;
  /** Keeps parsed fonts between documents; without one, each render parses its fonts anew. */
  fontCache?: FontCache;
  /** The generation time, for `now` runs: the engine never reads the clock (adr/0028). */
  now?: Date;
  /**
   * The compatibility profile: which frozen layout behaviour to use (adr/0056). Without one, the
   * latest. A published version records the one it was made with.
   */
  profile?: string;
  /** The profiles to choose from. Hosts leave it out: only tests of the profile mechanism give it. */
  profiles?: readonly Profile[];
  /** Keeps laid-out text between documents, so that only what changed is set again (adr/0058). */
  layoutCache?: LayoutCache;
  /**
   * Milliseconds, such as `performance.now`. Given, the report has the time of each stage; the engine
   * never reads the clock itself (adr/0059).
   */
  clock?: () => number;
  /**
   * The family formulas are set in, which the resources must have with a MATH table. Missing, or
   * without one, the first math font listed for `Zmth` is used, with a warning (adr/0120).
   */
  mathFont?: string;
  /**
   * Runs the design check with these settings and puts what it finds in `report.design`
   * (docs/specs/design-check.md; adr/0161).
   */
  designCheck?: DesignCheckOptions;
  /**
   * The language to show the template in (adr/0173): its translation for that language, else its own
   * text. Without one, the data value at the template's `languageFrom` path, if it has one.
   */
  language?: string;
  /**
   * Redaction labels (adr/0216): text marked with one of them is drawn as a black bar and none of it
   * is written; `*` stands for every label. Without any, marked text shows as it is.
   */
  redact?: readonly string[];
  /**
   * Also give the sections as their blocks, with `repeat`, `if` and components expanded and runs
   * filled from the data, for exports that are not laid out by the engine, such as Word (adr/0217).
   */
  keepResolved?: boolean;
}

/** A section as an export to another format reads it (adr/0217). */
export interface ResolvedSection {
  id: string;
  /** In points. */
  size: { width: number; height: number };
  margins: { top: number; right: number; bottom: number; left: number };
  /** Ordinary blocks with their runs filled; a table bound to data keeps its binding. */
  body: Block[];
  /** Filled too, but for page numbers, page counts and running titles. */
  header: Partial<Record<'default' | 'first' | 'even' | 'last', Block[]>>;
  footer: Partial<Record<'default' | 'first' | 'even' | 'last', Block[]>>;
}

export interface ResolvedDocument {
  sections: ResolvedSection[];
  /** What a block reads, for blocks whose content comes from the data, such as a bound table. */
  valuesOf(blockId: string): ValueReader;
}

export interface LaidOutDocument {
  /** The engine that laid it out, and the profile it laid it out with. */
  engine: { version: string; profile: string };
  /** What was done, for logs and repro bundles (adr/0059). */
  report: RenderReport;
  pages: Page[];
  displayLists: DisplayList[];
  /** The bookmarks, in the order they stand (adr/0080). */
  outline: OutlineEntry[];
  /** The pagination trace. */
  trace: BreakDecision[];
  fonts: DocumentFonts['data'];
  /**
   * The files of the images the blocks asked for, by the IDs their commands give: also those of a
   * header or footer variant that no page uses. Each names the first block that asked.
   */
  images: { id: string; data: Uint8Array; blockId: string }[];
  /** The pages of other PDFs that sections show, by the IDs their commands give, and where each was asked. */
  pdfPages: { id: string; data: Uint8Array; page: number; path: string }[];
  /** What was used in place of what the template asks for, and the conditions fonts set. */
  warnings: PageloomError[];
  /** With `keepResolved` (adr/0217). */
  resolved?: ResolvedDocument;
}

// Numbers used to find the height of a header or footer before the pages are counted.
const PROVISIONAL: PageNumbers = {
  document: { number: 999, count: 999 },
  section: { number: 999, count: 999 },
  record: { number: 999, count: 999 },
};

const TITLE_LEVELS = [1, 2, 3] as const;

/** A heading's level and text, as running titles show it, for headings of levels 1 to 3. */
function titleOf(block: Block): { level: 1 | 2 | 3; text: string } | undefined {
  if (block.t !== 'heading') return undefined;
  const level = block.level ?? 1;
  if (level > 3) return undefined;
  const text = block.runs
    .map((run) => (run.r !== 'text' ? '' : run.marks?.redact !== undefined ? REDACTED : run.text))
    .join('');
  return { level: level as 1 | 2 | 3, text };
}

/** The page, by its number in the document, on which each box first stands. */
function pagesOf(pages: readonly Page[]): Map<string, number> {
  const found = new Map<string, number>();
  const visit = (box: LayoutBox, number: number) => {
    if (!found.has(box.id)) found.set(box.id, number);
    for (const child of box.children) visit(child, number);
  };
  for (const page of pages) for (const { box } of page.content) visit(box, page.index + 1);
  return found;
}

/** Whether a block, or one in it, shows a running title. Templates hold no data, so this reads only them. */
const showsTitles = (block: Block) => JSON.stringify(block).includes('"r":"runningTitle"');

/** The text at a data path, such as `customer.language`; undefined when it is not a string. */
function languageFromData(path: string | undefined, data: unknown): string | undefined {
  if (path === undefined) return undefined;
  let value: unknown = data;
  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function warningOf(code: ErrorCode, path: string, detail?: string): PageloomError {
  return {
    code,
    message: detail ? `${ERROR_CODES[code]} ${detail}` : ERROR_CODES[code],
    stage: 'render',
    path,
  };
}

function check(input: unknown, warnings: PageloomError[]): TemplateDocument {
  const result = validateTemplate(input);
  if (!result.ok) throw new RenderError(result.errors);
  const issues = lintTemplate(result.template);
  const errors = issues.filter((issue) => issue.severity === 'error');
  if (errors.length > 0) throw new RenderError(errors);
  for (const { severity: _, ...warning } of issues) warnings.push(warning);
  return result.template;
}

/**
 * A linked section takes each header and footer variant it does not set, `null` included, from the
 * section before it in the template, whether or not that one is shown (adr/0068).
 */
function linked(sections: PreparedSection[]): PreparedSection[] {
  const out: PreparedSection[] = [];
  for (const prepared of sections) {
    const previous = out.at(-1);
    out.push(
      !previous || prepared.section.linkToPrevious === false
        ? prepared
        : {
            ...prepared,
            header: { ...previous.header, ...prepared.header },
            footer: { ...previous.footer, ...prepared.footer },
          },
    );
  }
  return out;
}

/** The room between a picture that text wraps beside and the text, in points (adr/0219). */
const WRAP_GAP = 8;

/** The most times the pages are broken, each time with taller headers or footers (adr/0066). */
const MOST_PASSES = 3;

/** Text counts as overflowing its box by more than this, in points: lengths are sums of fractions. */
const OVERFLOW = 0.01;

// A style rule takes more time than a step of an expression, whether or not it holds.
const RULE_STEPS = 5;

/** The most characters of text the blocks of a document may show together. */
const MOST_TEXT = 10_000_000;
// The most symbols a document encodes, and the most bytes of UTF-8 in all of them, which the time
// to encode follows (adr/0045).
const MOST_SYMBOLS = 6000;
const MOST_SYMBOL_BYTES = 200_000;
const utf8 = new TextEncoder();

// What a block asks of the paginator.
const FLOW = [
  'keepTogether',
  'keepWithNext',
  'breakBefore',
  'breakAfter',
  'orphans',
  'widows',
  'allowSplit',
  'anchor',
  'breakBeforeIfLessThan',
] as const satisfies readonly (keyof FlowOptions)[];

/** Whether the columns around a block carry out one of its rules. */
const columnRule = (key: keyof FlowOptions, rules: FlowOptions): boolean => {
  if (key === 'breakBefore' || key === 'breakAfter') return rules[key] === 'column';
  return ['keepTogether', 'keepWithNext', 'orphans', 'widows', 'allowSplit'].includes(key);
};

const flowOptions = (block: Block): FlowOptions =>
  Object.fromEntries(FLOW.flatMap((key) => (block[key] === undefined ? [] : [[key, block[key]]])));

/** The header or footer blocks of each kind of page. */
type Running = Partial<Record<'default' | 'first' | 'even' | 'last', Block[] | null>>;

interface PreparedSection {
  section: Section;
  /** Its place in the template, which its paths name. */
  index: number;
  geometry: PageGeometry;
  body: Block[];
  header: Running;
  footer: Running;
  underlay: PageItem[];
  overlay: PageItem[];
  /** The IDs of the footnote paragraphs at the end of the body, and of the rule above them (adr/0128). */
  notes?: { ids: Set<string>; rule: string };
}

/** The items of an underlay or overlay, which stand on every page where their frames say. */
function framed(items: PageItem[] = [], path: string): PageItem[] {
  checkFrames(items, path, true);
  // Nothing moves on what is the same on every page.
  const pushed = items.findIndex((item) => item.pushDown);
  if (pushed >= 0) throw renderError('render.unsupported', `${path}[${pushed}].pushDown`);
  return items;
}

function prepare(section: Section, index: number): PreparedSection {
  const path = `sections[${index}]`;
  for (const key of ['orderBinding', 'fitToPages', 'forEach'] as const) {
    if (section[key] !== undefined) throw renderError('render.unsupported', `${path}.${key}`);
  }
  return {
    section,
    index,
    geometry: pageGeometry(section, path),
    body: section.body,
    header: section.header ?? {},
    footer: section.footer ?? {},
    underlay: framed(section.underlay, `${path}.underlay`),
    overlay: framed(section.overlay, `${path}.overlay`),
  };
}

export async function layoutDocument(
  input: unknown,
  data: JsonValue,
  {
    plugins,
    resources,
    fontCache,
    layoutCache,
    clock,
    now,
    profile: profileName,
    profiles,
    mathFont,
    designCheck: designOptions,
    language: asked,
    redact,
    keepResolved,
  }: RenderOptions,
): Promise<LaidOutDocument> {
  // Blocks with fields whose data is empty, for the design check.
  const emptyFields = new Map<string, string[]>();
  const timings: Partial<Record<Stage, number>> = {};
  const tick = () => clock?.() ?? 0;
  const lap = (stage: Stage, from: number) => {
    if (clock) timings[stage] = (timings[stage] ?? 0) + (clock() - from);
  };
  const started = tick();
  const profile = resolveProfile(profileName, profiles);
  const lintWarnings: PageloomError[] = [];
  const checked = check(input, lintWarnings);
  // The language (adr/0173): the one asked for, else the data's, then the template's text in it.
  const wanted = asked ?? languageFromData(checked.languageFrom, data);
  const translated = translateTemplate(redactTemplate(checked, redact), wanted);
  const languageWarnings = translated.unavailable
    ? [warningOf('render.language_unavailable', 'language', wanted)]
    : [];
  const template = translated.template;
  // The data stage (adr/0137): every problem at once, before anything is laid out.
  const dataCheck = validateData(template.dataSchema, data);
  if (!dataCheck.ok) throw new RenderError(dataCheck.errors);
  const values = createValues(template.computed, data);
  // Every section is checked, also one that its condition leaves out of this document.
  const every = linked(template.sections.map(prepare));
  const written = every.filter(({ section }, index) =>
    section.when === undefined ? true : values.condition(section.when, `sections[${index}].when`),
  );
  if (written.length === 0) throw renderError('render.no_sections');
  const pdfPages = createDocumentPdfPages();
  for (const { geometry, index } of written) {
    if (geometry.background) {
      pdfPages.request(geometry.background.pdf, `sections[${index}].page.background.pdf`);
    }
  }
  const heldBy: HeldBy = (block) => {
    const mode = plugins.get(block.t)?.holdsChildren;
    if (!mode) return undefined;
    if (mode === true) {
      const { children } = block as Block & { children: Block[] };
      return { blocks: children, with: (shown) => ({ ...block, children: shown.flat() }) as Block };
    }
    if (mode === 'cells') {
      const { rows } = block as Block & { rows?: (TableCell | null)[][] };
      // A table of bound rows holds no blocks.
      if (!rows) return undefined;
      const blocks = rows.flatMap((row) => row.flatMap((cell) => cell?.blocks ?? []));
      const withShown = (shown: readonly (readonly Block[])[]) => {
        let at = 0;
        const cells = rows.map((row) =>
          row.map(
            (cell) => cell && { ...cell, blocks: cell.blocks.flatMap(() => shown[at++] ?? []) },
          ),
        );
        return { ...block, rows: cells } as Block;
      };
      return { blocks, with: withShown };
    }
    const { children: items } = block as Block & { children: CanvasItem[] };
    return {
      blocks: items.map((item) => item.block),
      with: (shown) => ({ ...block, children: inFrames(items, shown) }) as Block,
    };
  };
  const { components = {} } = template;
  /** What a block reads, and the runs it shows with its data in them. */
  // The lists already counted, as a block asks for one more than once.
  const counted = new Set<string>();
  // The readers of a list's items, made once for each block.
  const itemReaders = new Map<string, readonly Values[]>();
  /** Values that count each list they show once, at `key`, as made by the block at `at`. */
  const counting = (own: Values, key: string, at: string): Values => {
    const list = (path: string) => {
      const found = own.list(path);
      const listed = `${key}\n${path}`;
      if (!counted.has(listed)) {
        // Every block that shows a list makes something of each item (adr/0043).
        own.take(found.length, at);
        counted.add(listed);
      }
      return found;
    };
    const eachItem = (path: string): readonly Values[] => {
      const listed = `${key}\n${path}`;
      let found = itemReaders.get(listed);
      if (!found) {
        list(path);
        found = own
          .items(path, {}, at, false)
          .map((make, i) => counting(make(), `${listed}\n${i}`, at));
        itemReaders.set(listed, found);
      }
      return found;
    };
    return { ...own, list, eachItem };
  };
  // Where each block stands, as the last pass found it, for references to a page (adr/0079). Before
  // the first pass they show as many zeros as the pages have digits.
  let pageOf = new Map<string, number>();
  let pageDigits = 1;
  const shownPages = new Map<string, number | undefined>();
  let indexed: ReturnType<typeof indexBlocks> | undefined;
  const bodyBlocks = () => {
    indexed ??= indexBlocks(
      sections.map((section) => section.body),
      heldBy,
    );
    return indexed;
  };
  const read = (block: Block) => {
    const own = expansion.valuesOf(block.id);
    return { data: own.data, values: counting(own, block.id, block.id) };
  };
  const filled = (block: Block, page?: RunningPage, keepPageRuns = false): Block => {
    const held = heldBy(block);
    // What a container holds is filled block by block: each may read an item of its own.
    const own = held ? held.with(held.blocks.map(() => [])) : block;
    const done = replaceRuns(own, {
      values: expansion.valuesOf(block.id),
      linkTarget: (target) => expansion.linkTarget(block.id, target),
      reference: (run, path) => {
        const note = notes.get(run.target);
        if (note) {
          // The number in the text leads to the note; the note's own number leads back (adr/0128).
          const call = run.show === 'number';
          return {
            r: 'text',
            text: note.label,
            marks: {
              script: 'super',
              link: `#${call ? run.target : note.call}`,
              ...(!call && !notesStyled && { size: NOTE_SIZE }),
            },
          };
        }
        const target = expansion.linkTarget(block.id, run.target);
        if (!bodyBlocks().get(target)) {
          throw renderError(
            'render.unsupported',
            path,
            `"${run.target}" is not a block of the body.`,
          );
        }
        let shown: string;
        if (run.show === 'page') {
          const number = pageOf.get(target);
          shownPages.set(target, number);
          shown = number === undefined ? '0'.repeat(pageDigits) : String(number);
        } else {
          shown = referenceText(
            run.show,
            target,
            path,
            bodyBlocks(),
            captioned,
            expansion.valuesOf,
          );
        }
        return { r: 'text', text: shown, marks: { link: `#${target}` } };
      },
      ...(page && { page }),
      ...(now && { now }),
      ...(keepPageRuns && { keepPageRuns }),
      ...(designOptions && {
        emptyField: (path: string) => {
          const paths = emptyFields.get(block.id) ?? [];
          if (!paths.includes(path)) paths.push(path);
          emptyFields.set(block.id, paths);
        },
      }),
    });
    if (!held) return done;
    // The runs of the container itself, then each block it holds, put back where it stood.
    const filledHeld = held.blocks.map((child) => [filled(child, page, keepPageRuns)]);
    return { ...done, ...held.with(filledHeld) } as Block;
  };

  const pluginFor = (block: Block): BlockPlugin<StoredBlock> => {
    const plugin = plugins.get(block.t);
    if (!plugin) throw renderError('template.block_type', block.id, block.t);
    return plugin;
  };
  // A block's style is asked for more than once, and its conditions give one answer.
  const styles = new Map<string, ResolvedStyle>();
  /** A rule's style over another, with errors that say which rule it is. */
  const ruleStyle = (style: Style, base: ResolvedStyle, at: string): ResolvedStyle => {
    try {
      return resolveStyle(template, style, base);
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      throw new RenderError(
        error.errors.map((found) => ({ ...found, path: `${at}.${found.path ?? 'style'}` })),
      );
    }
  };
  /** The block's named style, with those of its conditions that hold over it (adr/0039). */
  const styleOf = (block: Block): ResolvedStyle => {
    let style = styles.get(block.id);
    if (style) return style;
    style = resolveStyle(template, block.style);
    const { values } = read(block);
    for (const [i, rule] of (block.styleWhen ?? []).entries()) {
      const at = `${block.id}.styleWhen[${i}]`;
      values.work(RULE_STEPS, at);
      // Read whether or not it holds, so that a style that cannot be set fails for all data.
      const over = ruleStyle(rule.style, style, at);
      if (values.condition(rule.when, `${at}.when`)) style = over;
    }
    styles.set(block.id, style);
    return style;
  };

  // A block type is checked wherever it stands, also where a condition hides it from this data.
  for (const { body, header, footer, underlay, overlay } of every) {
    const placed = [...underlay, ...overlay].map((item) => [item.block]);
    const lists = [body, ...Object.values(header), ...Object.values(footer), ...placed];
    for (const block of lists.flatMap((blocks) => branches(blocks ?? [], components, heldBy))) {
      // Third-party blocks are refused with their own message, when shown.
      if (block.t.startsWith('x-')) continue;
      // A contents is filled by the engine, in the body of a section (adr/0081).
      if (block.t === 'toc') continue;
      if (pluginFor(block).holdsChildren === 'items') {
        const { children } = block as Block & { children: CanvasItem[] };
        checkFrames(children, `${block.id}.children`);
      }
    }
  }
  // Conditions are decided once: what a header holds does not change from page to page.
  const expansion = createExpansion(values, components, heldBy);
  const shownRunning = (set: Running): Running =>
    Object.fromEntries(
      Object.entries(set).map(([kind, blocks]) => [kind, blocks && expansion.expand(blocks)]),
    );
  const shownFramed = (items: PageItem[]) =>
    inFrames(
      items,
      items.map((item) => expansion.expand([item.block])),
    );
  const captionCounters = newCounters();
  const captioned = new Map<string, Captioned>();
  const contentsWarnings: PageloomError[] = [];
  const captionedBodies = written.map((section) =>
    numberCaptions(expansion.expand(section.body), heldBy, {
      counters: captionCounters,
      found: captioned,
      styled: template.styles?.caption !== undefined,
    }),
  );
  const filledBodies = fillContents(
    captionedBodies,
    written.map(({ geometry: { size, margins } }) => size.width - margins.left - margins.right),
    heldBy,
    {
      titleOf: (heading) =>
        plain((heading as Block & { runs: Run[] }).runs, expansion.valuesOf(heading.id)).trim(),
      styled: template.styles?.toc !== undefined,
      warnings: contentsWarnings,
    },
  );
  // Footnotes leave the flow as paragraphs after the body, set at the foot of their pages (adr/0128).
  const notes = new Map<string, Note>();
  const notesStyled = template.styles?.footnote !== undefined;
  const sections = written.map((section, at): PreparedSection => {
    const listed = numberLists(filledBodies[at] as Block[], heldBy);
    const taken = takeFootnotes(listed, heldBy, section.section.footnotes, {
      found: notes,
      counted: notes.size,
      styled: notesStyled,
    });
    const rule = `${section.section.id}.footnotes`;
    const hasNotes = taken.notes.length > 0;
    return {
      ...section,
      body: hasNotes
        ? [...taken.body, { id: rule, t: 'horizontalRule' } as Block, ...taken.notes]
        : taken.body,
      header: shownRunning(section.header),
      footer: shownRunning(section.footer),
      underlay: shownFramed(section.underlay),
      overlay: shownFramed(section.overlay),
      ...(hasNotes && { notes: { ids: new Set(taken.notes.map((note) => note.id)), rule } }),
    };
  });

  // Everything is checked and loaded before anything is measured.
  const needs: TextNeed[] = [];
  let characters = 0;
  let symbols = 0;
  // The first block that sets a formula, for which the math font is loaded.
  let mathFirst: string | undefined;
  const images = createDocumentImages();
  let symbolBytes = 0;
  const collect = (block: Block) => {
    if (block.t.startsWith('x-')) {
      throw renderError('render.unsupported', block.id, 'Third-party blocks.');
    }
    for (const key of ['effects'] as const) {
      if (block[key] !== undefined) {
        throw renderError('render.unsupported', `${block.id}.${key}`);
      }
    }
    const plugin = pluginFor(block);
    const issues = [
      ...plugin.validate(block, { ...read(block), path: block.id }),
      ...(plugin.lint?.(block, template) ?? []),
    ];
    const errors = issues.filter((issue) => issue.severity === 'error');
    if (errors.length > 0) throw new RenderError(errors);
    const own = read(block);
    for (const request of plugin.resources?.(block, own.data, own.values) ?? []) {
      if (request.kind === 'symbol') {
        symbols += 1;
        symbolBytes += utf8.encode(request.value).length;
        if (symbols > MOST_SYMBOLS || symbolBytes > MOST_SYMBOL_BYTES) {
          throw renderError('render.symbol_limit', block.id);
        }
        continue;
      }
      if (request.kind === 'math') {
        mathFirst ??= block.id;
        continue;
      }
      if (request.kind === 'image') {
        // Counted as a character, so that no repeat holds pictures without end.
        characters += 1;
        if (characters > MOST_TEXT) throw renderError('render.text_limit', block.id);
        images.request(request.source, block.id);
        continue;
      }
      if (request.kind !== 'text') {
        throw renderError('render.unsupported', block.id, 'PDF pages.');
      }
      // Counted before anything is laid out: a repeat can copy one long text into every item.
      characters += request.text.length;
      if (characters > MOST_TEXT) throw renderError('render.text_limit', block.id);
      const base = styleOf(block);
      needs.push({ text: request.text, style: resolveStyle(template, request.style, base) });
    }
  };
  /** A block of the body, a header or a footer, and every block inside it. */
  const collectAll = (top: Block) => {
    collect(top);
    const within = blocksWithin(top);
    // The blocks directly in columns: the columns carry out some of what they ask (adr/0076).
    const ofColumns = new Set(
      [top, ...within].flatMap((found) =>
        found.t === 'columns' ? found.children.map((child) => child.id) : [],
      ),
    );
    for (const inner of within) {
      // The paginator sees only the outer box, so a rule on an inner one would be lost.
      const rules = flowOptions(inner);
      const [rule] = Object.keys(rules).filter(
        (key) => !(ofColumns.has(inner.id) && columnRule(key as keyof FlowOptions, rules)),
      );
      if (rule) throw renderError('render.unsupported', `${inner.id}.${rule}`);
      collect(inner);
    }
  };
  const running = new Map<string, Block>();
  const repeatedOf = ({ header, footer, underlay, overlay }: PreparedSection) => [
    ...[...Object.values(header), ...Object.values(footer)].flatMap((blocks) => blocks ?? []),
    ...[...underlay, ...overlay].map((item) => item.block),
  ];
  // A running title is measured as the longest heading of its level, and the fonts are chosen for all of
  // them (adr/0070). The headings are read only where a title is shown.
  const titles = new Map<1 | 2 | 3, string[]>(TITLE_LEVELS.map((level) => [level, []]));
  if (sections.some((section) => repeatedOf(section).some(showsTitles))) {
    for (const { body } of sections) {
      for (const top of body) {
        const shown = filled(top);
        for (const block of [shown, ...blocksWithin(shown)]) {
          const title = titleOf(block);
          if (title) titles.get(title.level)?.push(title.text);
        }
      }
    }
  }
  const longest = (texts: string[]) =>
    texts.reduce((found, text) => (text.length > found.length ? text : found), '');
  const provisional: RunningPage = {
    numbers: PROVISIONAL,
    titles: Object.fromEntries(
      TITLE_LEVELS.map((level) => [level, longest(titles.get(level) ?? [])]),
    ),
  };
  const everyTitle: RunningPage = {
    numbers: PROVISIONAL,
    titles: Object.fromEntries(
      TITLE_LEVELS.map((level) => [level, [...new Set(titles.get(level))].join(' ')]),
    ),
  };
  for (const { section, body, header, footer, underlay, overlay } of sections) {
    for (const block of body) collectAll(filled(block));
    // Line numbers are set in the document's own style (adr/0181).
    if (section.lineNumbers)
      needs.push({ text: '0123456789', style: resolveStyle(template, undefined) });
    // What stands on every page, and may show the number of the page.
    const repeated = [
      ...[...Object.values(header), ...Object.values(footer)].flatMap((blocks) => blocks ?? []),
      ...[...underlay, ...overlay].map((item) => item.block),
    ];
    // A rule on how an item breaks between pages would be lost: it stands where its frame says.
    for (const { block } of [...underlay, ...overlay]) {
      const [rule] = Object.keys(flowOptions(block));
      if (rule) throw renderError('render.unsupported', `${block.id}.${rule}`);
    }
    for (const block of repeated) {
      const measured = filled(block, provisional);
      if (showsTitles(block)) collectAll(filled(block, everyTitle));
      else collectAll(measured);
      for (const found of [measured, ...blocksWithin(measured)]) {
        running.set(found.id, found);
      }
    }
  }
  const fonts = await loadFonts(template, resources, needs, fontCache);
  const math =
    mathFirst === undefined
      ? undefined
      : await loadMathFont(resources, fontCache, mathFirst, mathFont);
  const mathOf = () => {
    if (!math) throw renderError('resource.font_missing', undefined, 'No formula asked for one.');
    return math.font;
  };
  // The files the writer embeds: the math font's too, once.
  const fontFiles =
    math && !fonts.data.some((file) => file.id === math.file.id)
      ? [...fonts.data, math.file]
      : fonts.data;
  const text = createTextService(fonts.chain, layoutCache, math && mathOf);
  // Text that was shrunk to fit its box, by block: the smallest scale it was laid out at.
  const shrunk = new Map<string, number>();
  // Text taller than its box, by block: the most it was, in points.
  const overflowed = new Map<string, number>();
  // Keep rules the paginator had to ignore.
  const kept: KeepIgnored[] = [];
  // What stands beside the top of a paragraph's text, by block: a picture it wraps beside (adr/0219).
  const besides = new Map<string, TextBeside>();
  // Besides that `layoutChildren` set, which its next call for the block without one takes away.
  const besideByParent = new Set<string>();
  // Where a paragraph's text continues from, by block, while it is set in a linked frame (adr/0225).
  const flows = new Map<string, number>();
  const textFor = (blockId: string): TextService => ({
    measure: (content) => text.measure(content),
    layout(written, width, box) {
      const beside = besides.get(blockId);
      const from = flows.get(blockId);
      const content =
        beside || from ? { ...written, ...(beside && { beside }), ...(from && { from }) } : written;
      const result = text.layout(content, width, box);
      if (box && result.height > box.height + OVERFLOW) {
        overflowed.set(blockId, Math.max(overflowed.get(blockId) ?? 0, result.height - box.height));
      }
      if (result.scale !== undefined) {
        shrunk.set(blockId, Math.min(shrunk.get(blockId) ?? 1, result.scale));
      }
      return result;
    },
  });

  await images.load(resources);
  await pdfPages.load(resources);
  lap('resolve', started);
  const prepared: PreparedResources = {
    image: images.image,
    pdfPage: pdfPages.page,
    math: mathOf,
  };

  // The blocks as their plugins saw them, and the context each was laid out in.
  const laidOut = new Map<string, { block: Block; ctx: LayoutContext }>();

  // The blocks of headers and footers as filled with placeholder numbers, by ID. They are measured
  // in place of those of each page, so that a width does not move with a page number.
  const measuredAs = running;
  const sizes = new WeakMap<Block, Map<number, Measurement>>();
  /** A block's size, worked out once for each width. */
  const measureBlock = (written: Block, constraints: Constraints): Measurement => {
    const block = measuredAs.get(written.id) ?? written;
    let known = sizes.get(block);
    if (!known) {
      known = new Map();
      sizes.set(block, known);
    }
    let size = known.get(constraints.maxWidth);
    if (!size) {
      size = atBlock(block, () => pluginFor(block).measure(block, contextFor(block), constraints));
      known.set(constraints.maxWidth, size);
    }
    return size;
  };
  /** Runs what a plugin does for a block, with errors that say which block it was. */
  const atBlock = <T>(block: Block, task: () => T): T => {
    try {
      return task();
    } catch (error) {
      if (error instanceof TextError) throw renderError('render.text', block.id, error.message);
      // The text service knows the address is wrong, but not which block holds it.
      if (error instanceof RenderError && error.errors[0]?.code === 'render.link') {
        throw new RenderError(error.errors.map((found) => ({ path: block.id, ...found })));
      }
      throw error;
    }
  };
  // The room for content of the section whose body is being laid out.
  let pageRoom: number | undefined;
  const contextFor = (block: Block, frameHeight?: number): LayoutContext => {
    const style = styleOf(block);
    return {
      ...read(block),
      switches: profile.switches,
      style,
      resolveStyle: (value, base = style) => resolveStyle(template, value, base),
      text: textFor(block.id),
      resources: prepared,
      measureChildren(blocks, constraints) {
        return blocks.reduce<Measurement>(
          (total, child) => {
            const size = measureBlock(child, constraints);
            return { min: Math.max(total.min, size.min), max: Math.max(total.max, size.max) };
          },
          { min: 0, max: 0 },
        );
      },
      layoutChildren: (blocks, width, height, beside, from) =>
        blocks.map((child) => {
          if (beside) {
            besides.set(child.id, beside);
            besideByParent.add(child.id);
          } else if (besideByParent.delete(child.id)) besides.delete(child.id);
          if (!from) return layoutBlock(child, width, height);
          flows.set(child.id, from);
          try {
            return layoutBlock(child, width, height);
          } finally {
            flows.delete(child.id);
          }
        }),
      split: (box, at) => splitBox(box, at),
      ...(pageRoom !== undefined && { pageRoom }),
      ...(frameHeight !== undefined && { frameHeight }),
    };
  };
  /** Divides a box at one of its opportunities, through the plugin that made it. */
  const splitBox = (box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox] => {
    const found = laidOut.get(box.source.blockId);
    const plugin = plugins.get(box.type);
    if (!found || !plugin?.fragment) {
      const detail = 'The block cannot be split: what it holds is not made smaller to fit it.';
      throw renderError('render.block_too_tall', box.id, detail);
    }
    return plugin.fragment(box, at, found.ctx);
  };
  const layoutBlock = (block: Block, width: number, frameHeight?: number): LayoutBox => {
    const ctx = contextFor(block, frameHeight);
    laidOut.set(block.id, { block, ctx });
    const box = atBlock(block, () => pluginFor(block).layout(block, ctx, width));
    return { ...box, keep: { ...box.keep, ...flowOptions(block) } };
  };
  /**
   * A picture that text wraps beside, with the paragraphs after it that start beside it, from
   * `blocks[at]`: one box kept on one page, and the index of the first block after it (adr/0219).
   * Nothing where they would not fit on a page together: they then stand one under another.
   */
  const wrapGroup = (
    blocks: readonly Block[],
    at: number,
    width: number,
  ): { box: LayoutBox; next: number } | undefined => {
    const image = blocks[at] as Extract<Block, { t: 'image' }>;
    const { side, gap = WRAP_GAP } = image.wrap as ImageWrap;
    if (image.width === undefined) {
      const detail = 'A picture that text wraps beside sets its width.';
      throw renderError('render.unsupported', `${image.id}.wrap`, detail);
    }
    const own = image.width;
    // A caption goes under its picture, which does not wrap yet; one too wide to leave room beside
    // it stands alone.
    if (image.caption) return undefined;
    if (own + gap >= width) return undefined;
    const picture = layoutBlock(image, own);
    const reach = picture.height + gap;
    const room = own + gap;
    const children: LayoutBox[] = [{ ...picture, x: side === 'left' ? 0 : width - own, y: 0 }];
    let y = 0;
    let next = at + 1;
    const wrapped: string[] = [];
    for (; next < blocks.length && y < reach; next += 1) {
      const block = blocks[next] as Block;
      if (block.t !== 'paragraph' && block.t !== 'heading') break;
      if (styleOf(block).dropCap) break;
      // A word too wide for the lines beside the picture: the paragraph goes under it.
      if (measureBlock(block, { maxWidth: width }).min > width - room) break;
      besides.set(block.id, { height: reach - y, width: room, side });
      wrapped.push(block.id);
      const box = layoutBlock(block, width);
      children.push({ ...box, x: 0, y });
      y += box.height;
    }
    const height = Math.max(reach, y);
    if (pageRoom !== undefined && height > pageRoom) {
      for (const id of wrapped) besides.delete(id);
      return undefined;
    }
    const box: LayoutBox = {
      id: `${image.id}.wrap`,
      kind: 'block',
      type: GROUP_BOX_TYPE,
      x: 0,
      y: 0,
      width,
      height,
      children,
      breaks: [],
      keep: { ...picture.keep, ...children.at(-1)?.keep },
      source: { blockId: image.id, path: `${image.id}.wrap` },
    };
    return { box, next };
  };
  /** Blocks one under another; a picture that text wraps beside takes the paragraphs beside it. */
  const stack = (blocks: readonly Block[], width: number) => {
    let height = 0;
    const boxes: LayoutBox[] = [];
    for (let at = 0; at < blocks.length; at += 1) {
      const block = blocks[at] as Block;
      const group = block.t === 'image' && block.wrap ? wrapGroup(blocks, at, width) : undefined;
      const box = group?.box ?? layoutBlock(block, width);
      boxes.push({ ...box, x: 0, y: height });
      height += box.height;
      if (group) at = group.next - 1;
    }
    return { boxes, height };
  };

  /** An item of an underlay or overlay, which is not stretched or clipped to its frame. */
  const framedBox = ({ frame, block }: CanvasItem): RunningBox => ({
    height: frame.h,
    layout: (page) => ({
      ...layoutBlock(filled(block, page), frame.w, frame.h),
      x: frame.x,
      y: frame.y,
      ...(frame.rotation && {
        rotation: { degrees: frame.rotation, centre: { x: frame.w / 2, y: frame.h / 2 } },
      }),
    }),
  });

  /**
   * The numbers beside a page's body lines (adr/0181): each line's baseline once, whatever
   * column or cell it is in; not lines turned, in canvases or in notes. Drawn as an artifact.
   */
  const NUMBER_EDGE = 4;
  const NUMBER_GAP = 2;
  const lineNumberBox = (
    page: Page,
    settings: NonNullable<SectionSetup['lineNumbers']>,
    left: number,
    before: number,
    sectionId: string,
  ): { box?: LayoutBox; count: number } => {
    // Lines side by side (columns, cells) share a number: keyed by their baseline to half a point.
    const baselines = new Map<number, number>();
    const walk = (box: LayoutBox, x: number, y: number) => {
      if (box.rotation || box.type === 'canvas' || box.tag?.role === 'Note') return;
      for (const line of box.lines ?? []) {
        const at = y + line.y + line.baseline;
        const key = Math.round(at * 2) / 2;
        if (line.runs.length > 0 && !baselines.has(key)) baselines.set(key, at);
      }
      for (const child of box.children) walk(child, x + child.x, y + child.y);
    };
    for (const { box } of page.content) walk(box, box.x, box.y);
    const sorted = [...baselines.values()].sort((a, b) => a - b);
    const width = 36;
    const children: LayoutBox[] = [];
    sorted.forEach((baseline, i) => {
      const number = before + i + 1;
      if (number % settings.every !== 0) return;
      const block: Block = {
        id: `${sectionId}.line-${page.index}-${i}`,
        t: 'paragraph',
        paragraph: { align: 'end' },
        runs: [{ r: 'text', text: String(number), marks: { size: 8, color: '#666666' } }],
      } as Block;
      const laid = layoutBlock(block, width);
      const first = laid.lines?.[0];
      children.push({ ...laid, x: 0, y: baseline - (first ? first.y + first.baseline : 0) });
    });
    const count = before + sorted.length;
    if (children.length === 0) return { count };
    // Where the widest number starts in the box: the numbers end at its right edge.
    let start = width;
    for (const child of children)
      for (const run of child.lines?.[0]?.runs ?? []) start = Math.min(start, run.x[0] ?? width);
    // A narrow margin brings the numbers nearer the text, so they stay on the page (4 pt from its
    // edge, at least 2 pt from the text); with no room at all they start at the edge.
    let x = left - settings.distance - width;
    if (x + start < NUMBER_EDGE)
      x = Math.max(Math.min(NUMBER_EDGE - start, left - NUMBER_GAP - width), -start);
    return {
      count,
      box: {
        id: `${sectionId}.lines-${page.index}`,
        kind: 'block',
        type: GROUP_BOX_TYPE,
        x,
        y: 0,
        width,
        height: page.size.height,
        children,
        breaks: [],
        keep: {},
        source: { blockId: sectionId, path: `${sectionId}.lineNumbers` },
      },
    };
  };

  const paginator = createPaginator();
  // The pages are broken, then each header and footer is laid out with its page's numbers. Where one
  // is taller than with the placeholders, the pages are broken again with that height (adr/0066).
  const paginateAll = (taller: ReadonlyMap<string, number>) => {
    const trace: BreakDecision[] = [];
    kept.length = 0;
    // The pages of its section each underlay and overlay item stands on.
    type Layers = Record<'underlay' | 'overlay', PageKind[]>;
    const results: { setup: SectionSetup; pages: Page[]; layers: Layers }[] = [];
    let pageCount = 0;
    const lastSection = sections.at(-1)?.section;
    for (const {
      section,
      geometry,
      body,
      header,
      footer,
      underlay,
      overlay,
      notes: noted,
    } of sections) {
      const { size, margins } = geometry;
      const width = size.width - margins.left - margins.right;

      const runningBox = (blocks: Block[], id: string): RunningBox => {
        const layout = (page: RunningPage): LayoutBox => {
          const { boxes, height } = stack(
            blocks.map((block) => filled(block, page)),
            width,
          );
          return {
            id,
            kind: 'block',
            type: GROUP_BOX_TYPE,
            x: 0,
            y: 0,
            width,
            height,
            children: boxes,
            breaks: [],
            keep: {},
            source: { blockId: section.id, path: id },
          };
        };
        return { height: Math.max(layout(provisional).height, taller.get(id) ?? 0), layout };
      };
      const variants = (set: Running, id: string): PageVariants => ({
        ...(set.default && { default: runningBox(set.default, `${id}.default`) }),
        ...Object.fromEntries(
          (['first', 'even', 'last'] as const).flatMap((kind) => {
            const blocks = set[kind];
            if (blocks === undefined) return [];
            return [[kind, blocks && runningBox(blocks, `${id}.${kind}`)]];
          }),
        ),
      });

      const setup: SectionSetup = {
        id: section.id,
        ...geometry,
        header: variants(header, `${section.id}.header`),
        footer: variants(footer, `${section.id}.footer`),
        underlay: underlay.map(framedBox),
        overlay: overlay.map(framedBox),
        numbering: section.numbering ?? 'document',
        firstNumber: section.firstNumber ?? 1,
        ...(section.lineNumbers && {
          lineNumbers: {
            every: section.lineNumbers.every ?? 1,
            restart: section.lineNumbers.restart ?? 'page',
            distance: section.lineNumbers.distance ?? 18,
          },
        }),
      };
      // The first, even, last and other pages may differ in their headers and footers.
      pageRoom = Math.min(
        ...[0, 1, 2].flatMap((index) =>
          [false, true].map((last) => {
            const { top, bottom } = contentArea(setup, index, pageCount, last);
            return bottom - top;
          }),
        ),
      );
      const layoutStart = tick();
      const tree = body.length
        ? stack(
            body.map((block) => filled(block)),
            width,
          ).boxes.map((box) =>
            // The rule above the notes is a third of the width (adr/0128).
            box.id === noted?.rule
              ? { ...box, y: 0, width: width / 3 }
              : noted?.ids.has(box.id)
                ? { ...box, y: 0, tag: { role: 'Note' as const } }
                : { ...box, y: 0 },
          )
        : [];
      pageRoom = undefined;
      lap('layout', layoutStart);
      const paginateStart = tick();
      // A section with nothing to show makes no page, unless the document would have none (adr/0063).
      const nothing =
        tree.length === 0 &&
        !geometry.background &&
        Object.keys({ ...setup.header, ...setup.footer }).length === 0 &&
        setup.underlay.length + setup.overlay.length === 0;
      const pages =
        nothing && (pageCount > 0 || section !== lastSection)
          ? []
          : paginator.paginate(tree, setup, {
              firstPage: pageCount,
              record: (decision) => trace.push(decision),
              adjust: (found) => kept.push(found),
              split: splitBox,
              ...(noted && { notes: noted }),
            });
      lap('paginate', paginateStart);
      pageCount += pages.length;
      const kinds = (items: PageItem[]) => items.map((item) => item.pages ?? 'all');
      results.push({
        setup,
        pages,
        layers: { underlay: kinds(underlay), overlay: kinds(overlay) },
      });
    }

    // Now that the pages are counted, headers and footers can show their numbers.
    const runningStart = tick();
    const countRepeated = createRepeatBudget();
    const grown = new Map<string, number>();
    // The last heading of each level started so far. The rest of a divided heading stands at the top
    // of a page, before any later one, so meeting it again changes nothing.
    const current: RunningTitles = {};
    const startHeadings = (box: LayoutBox) => {
      const block = laidOut.get(box.source.blockId)?.block;
      const title = block && titleOf(block);
      if (title) current[title.level] = title.text;
      for (const child of box.children) startHeadings(child);
    };
    // Lines counted so far, for line numbers that run on across pages (adr/0181).
    let lineCount = 0;
    for (const { setup, pages, layers } of results) {
      if (setup.lineNumbers?.restart !== 'document') lineCount = 0;
      for (const [index, page] of pages.entries()) {
        for (const { box } of page.content) startHeadings(box);
        const inSection = { number: index + setup.firstNumber, count: pages.length };
        const numbers: PageNumbers = {
          document: { number: page.index + 1, count: pageCount },
          section: inSection,
          record: inSection,
        };
        const onPage: RunningPage = { numbers, titles: { ...current } };
        const { number } = numbers[setup.numbering];
        page.numbering = { number, label: String(number), scope: setup.numbering };
        if (setup.print) page.print = setup.print;
        const { background } = setup;
        if (
          background &&
          (background.perPage === 'all' || (background.perPage === 'first') === (index === 0))
        ) {
          const { width, height } = pdfPages.page(background.pdf);
          page.background = { id: backgroundId(background.pdf), width, height };
        }
        const layout = (variants: PageVariants, top: (height: number) => number) => {
          const found = variantFor(variants, index, pages[0]?.index, index === pages.length - 1);
          if (!found) return undefined;
          const box = found.layout(onPage);
          // A shorter one stands in the room kept for it: a footer at the foot, a header at the top.
          if (box.height > found.height + 0.001) {
            grown.set(box.id, Math.max(grown.get(box.id) ?? 0, box.height));
          }
          const { left } = pageMargins(setup, index, pages[0]?.index);
          return { ...box, x: left, y: top(box.height) };
        };
        const header = layout(setup.header, () => setup.headerDistance);
        const footer = layout(
          setup.footer,
          (height) => page.size.height - setup.footerDistance - height,
        );
        if (header) page.header = header;
        if (footer) page.footer = footer;
        // Counted as each is made, so that no more is made than may be.
        const placed = (item: RunningBox) => {
          const box = item.layout(onPage);
          countRepeated(box);
          return box;
        };
        // Odd and even pages are those of the document, as for headers and footers.
        const shows: Record<PageKind, boolean> = {
          all: true,
          first: index === 0,
          rest: index > 0,
          odd: page.index % 2 === 0,
          even: page.index % 2 === 1,
          last: index === pages.length - 1,
        };
        const on = (items: RunningBox[], kinds: PageKind[]) =>
          items.flatMap((item, i) => (shows[kinds[i] ?? 'all'] ? [placed(item)] : []));
        page.underlay = on(setup.underlay, layers.underlay);
        page.overlay = on(setup.overlay, layers.overlay);
        if (setup.lineNumbers) {
          if (setup.lineNumbers.restart === 'page') lineCount = 0;
          const { left } = pageMargins(setup, index, pages[0]?.index);
          const numbered = lineNumberBox(page, setup.lineNumbers, left, lineCount, setup.id);
          lineCount = numbered.count;
          if (numbered.box) page.underlay = [...page.underlay, numbered.box];
        }
        if (header) countRepeated(header);
        if (footer) countRepeated(footer);
      }
    }

    lap('paginate', runningStart);
    return { trace, results, grown };
  };
  const taller = new Map<string, number>();
  const settle = () => {
    let found = paginateAll(taller);
    for (let tries = 1; found.grown.size > 0; tries++) {
      if (tries === MOST_PASSES)
        throw renderError('render.running_height', [...found.grown.keys()][0]);
      for (const [id, height] of found.grown) {
        taller.set(id, Math.max(taller.get(id) ?? 0, height));
      }
      found = paginateAll(taller);
    }
    return found;
  };
  let pass = settle();
  // A reference to a page shows the page the last pass found; the pages are broken again until each one
  // shows the page its block stands on (adr/0079).
  for (let tries = 1; ; tries++) {
    const stands = pagesOf(pass.results.flatMap((result) => result.pages));
    pageDigits = String(pass.results.reduce((sum, result) => sum + result.pages.length, 0)).length;
    const unsettled = [...shownPages].find(([id, number]) => stands.get(id) !== number);
    pageOf = stands;
    // Notes numbered by page take their numbers from where the last pass put them (adr/0128).
    const renumbered = numberByPage(notes, stands);
    if (!unsettled && !renumbered) break;
    if (tries === MOST_PASSES + 1) {
      throw renderError(
        'render.unsupported',
        unsettled?.[0],
        'The page numbers of references do not settle.',
      );
    }
    shownPages.clear();
    pass = settle();
  }
  const { trace, results } = pass;
  const pages = results.flatMap((result) => result.pages);
  // Running blocks are laid out again for every page, so the last layout's block stands for all.
  const targets = linkTargets(pages);
  const outline = outlineOf(pages, bodyBlocks(), captioned, expansion.valuesOf);
  // Each bookmark leads to an anchor, as a link does.
  for (const { blockId } of outline) if (!targets.has(blockId)) targets.set(blockId, blockId);
  const sources = {
    plugins,
    block: (id: string) => laidOut.get(id)?.block,
    targets,
    count: createDrawBudget(),
  };
  const drawStart = tick();
  const owners: (string | undefined)[][] = [];
  const displayLists = pages.map((page) => {
    if (!designOptions) return drawPage(page, sources);
    const drawnBy: (string | undefined)[] = [];
    owners.push(drawnBy);
    return drawPage(page, { ...sources, owner: (id) => drawnBy.push(id) });
  });
  lap('displayList', drawStart);
  const [missing] = targets;
  if (missing !== undefined) {
    const [target, from] = missing;
    const detail = `It leads to the block "${target}", which the body does not show.`;
    throw renderError('render.link', from, detail);
  }
  const engine = { version: engineVersion, profile: profile.name };
  const files = images.files();
  const report = buildReport({
    engine,
    counts: {
      sections: written.length,
      pages: pages.length,
      blocks: laidOut.size,
      characters,
      images: files.length,
      pdfPages: pdfPages.files().length,
      fonts: fontFiles.length,
    },
    fonts: fontFiles,
    ...(translated.language !== undefined && { language: translated.language }),
    warnings: [
      ...lintWarnings,
      ...languageWarnings,
      ...contentsWarnings,
      ...fonts.warnings,
      ...(math?.warnings ?? []),
    ],
    shrunk,
    overflowed,
    kept,
    rowSplits: trace.flatMap(({ boxId, page, at }) =>
      at?.kind === 'inside-row' ? [{ blockId: boxId, page }] : [],
    ),
    ...(clock && { timings }),
  });
  if (designOptions) {
    report.design = designCheck({
      pages,
      displayLists,
      owners,
      font: fonts.font,
      fontFiles,
      images: files,
      block: (id) => laidOut.get(id)?.block,
      faces: needs
        .filter(({ text }) => /\S/u.test(text))
        .map(({ style }) => ({
          family: template.fonts?.find((font) => font.id === style.font)?.family ?? style.font,
          weight: style.weight,
          italic: style.italic,
        })),
      emptyFields,
      adjustments: report.adjustments,
      options: designOptions,
    });
  }
  /** The sections as their blocks, for exports to other formats (adr/0217). */
  const resolvedOf = (): ResolvedDocument => {
    const running = (set: Running) =>
      Object.fromEntries(
        Object.entries(set).flatMap(([kind, blocks]) =>
          blocks ? [[kind, blocks.map((block) => filled(block, undefined, true))]] : [],
        ),
      );
    return {
      sections: sections.map(({ section, geometry, body, header, footer }) => ({
        id: section.id,
        size: { width: geometry.size.width, height: geometry.size.height },
        margins: { ...geometry.margins },
        body: body.map((block) => filled(block)),
        header: running(header),
        footer: running(footer),
      })),
      valuesOf: (blockId) => expansion.valuesOf(blockId),
    };
  };
  return {
    engine,
    report,
    pages,
    displayLists,
    outline,
    trace,
    fonts: fontFiles,
    images: files,
    pdfPages: pdfPages.files(),
    warnings: [
      ...languageWarnings,
      ...contentsWarnings,
      ...fonts.warnings,
      ...(math?.warnings ?? []),
    ],
    ...(keepResolved && { resolved: resolvedOf() }),
  };
}

export interface PdfOptions extends RenderOptions {
  /** The content of `harfbuzzjs/dist/harfbuzz-subset.wasm`. */
  subsetter: Uint8Array;
  /**
   * What the file says about itself. Its dates are the generation time, `now`, if that is given:
   * the engine never reads the clock (adr/0048).
   */
  metadata?: Omit<PdfMetadata, 'created' | 'modified'>;
  /** Whether the file has a structure tree: it does unless this is false (adr/0049). */
  tagged?: boolean;
  /** Files to carry inside the PDF, as they are (adr/0052). */
  attachments?: PdfAttachment[];
  /**
   * Passwords and permissions (AES-256). The keys are random, so the bytes differ from file to file
   * unless `seed` is given, for tests (adr/0122).
   */
  encryption?: PdfEncryption;
  /** A PDF/A-2b or 3b file: sRGB output intent and identification (adr/0123). */
  pdfA?: '2b' | '3b';
  /** A PDF/UA-1 file: needs a title and a language, from the metadata or the template (adr/0174). */
  pdfUA?: '1';
  /** An e-invoice: the profile of the attached XML; needs PDF/A-3b (adr/0175). */
  invoice?: InvoiceLevel;
  /** `cmyk`: every colour and picture as inks, without colour management (adr/0130). */
  color?: 'rgb' | 'cmyk';
  /**
   * Called once the document is laid out, before the first byte goes to the sink; throwing stops
   * the write. Hosts that stream use it to refuse a document (too many pages) before sending any of it.
   */
  beforeWrite?: (document: LaidOutDocument, copied: number) => void | Promise<void>;
  /**
   * Whole pages of other PDFs, written before and after the document's own as they are (adr/0103).
   * `beforeWrite` is told how many pages they add.
   */
  copied?: CopiedFiles;
}

/** A document written: also the number of pages copied before and after its own. */
export interface WrittenDocument extends LaidOutDocument {
  copied: { before: number; after: number };
}

/** The template's own PDF title and PDF/UA switch (adr/0228); the template was checked by layout. */
function templateOutput(template: unknown): { title?: string; pdfUA?: '1' } {
  if (typeof template !== 'object' || template === null) return {};
  const { title, pdfUA } = template as { title?: unknown; pdfUA?: unknown };
  return {
    ...(typeof title === 'string' && title !== '' && { title }),
    ...(pdfUA === '1' && { pdfUA }),
  };
}

/** Writes the document to `sink` as it goes. */
export async function writeDocument(
  sink: PdfSink,
  template: unknown,
  data: JsonValue,
  options: PdfOptions,
): Promise<WrittenDocument> {
  const document = await layoutDocument(template, data, options);
  const copied = copiedPages(options.copied ?? {}, new Set(document.pdfPages.map(({ id }) => id)));
  // The template's own title and PDF/UA switch are the defaults a request can override (adr/0228).
  const own = templateOutput(template);
  const pdfUA = options.pdfUA ?? (options.tagged === false ? undefined : own.pdfUA);
  const metadata = {
    ...(own.title !== undefined && { title: own.title }),
    ...options.metadata,
  };
  // PDF/UA says what the file is called and its language: a missing one is refused before any byte.
  if (pdfUA !== undefined) {
    if (options.tagged === false)
      throw renderError('render.accessible_pdf', undefined, 'Missing: tagged output.');
    if (metadata.title === undefined) {
      throw renderError('render.accessible_pdf', undefined, 'Missing: title.');
    }
    if ((metadata.language ?? document.report.language) === undefined) {
      throw renderError('render.accessible_pdf', undefined, 'Missing: language.');
    }
  }
  // PDF/A and PDF/UA forbid what makes a layer print-only or screen-only (adr/0180): refused before
  // any byte.
  if (
    (options.pdfA !== undefined || pdfUA !== undefined) &&
    document.displayLists.some((list) => list.commands.some((c) => c.op === 'beginLayer'))
  ) {
    throw renderError('render.layers_conformance', undefined);
  }
  await options.beforeWrite?.(document, copied.before.length + copied.after.length);
  const writeStart = options.clock?.() ?? 0;
  const { fonts, images } = document;
  const { now } = options;
  const dates = now ? { created: now, modified: now } : {};
  // The pages of other files are copied here, before anything is written.
  let writer: ReturnType<typeof createPdfWriter>;
  try {
    writer = createPdfWriter(sink, {
      fonts,
      images,
      pdfPages: [...copied.files, ...document.pdfPages].map(({ id, data, page }) => ({
        id,
        data,
        page,
      })),
      subsetter: options.subsetter,
      // The document's language unless the host names one (adr/0173).
      metadata: {
        ...(document.report.language !== undefined && { language: document.report.language }),
        ...metadata,
        ...dates,
      },
      ...(options.tagged !== undefined && { tagged: options.tagged }),
      ...(options.attachments && { attachments: options.attachments }),
      ...(options.encryption && { encryption: options.encryption }),
      ...(options.pdfA && { pdfA: options.pdfA }),
      ...(pdfUA && { pdfUA }),
      ...(options.invoice && { invoice: options.invoice }),
      ...(options.color && { color: options.color }),
      ...(document.outline.length > 0 && {
        outline: document.outline.map(({ title, level, blockId }) => ({
          title,
          level,
          destination: blockId,
        })),
      }),
    });
  } catch (error) {
    if (!(error instanceof BackgroundError)) throw error;
    const path = [...copied.files, ...document.pdfPages].find((file) => file.id === error.id)?.path;
    throw renderError(`pdf.${error.kind}`, path, error.message);
  }
  try {
    for (const list of copied.before) await writer.addPage(list);
    for (const list of document.displayLists) await writer.addPage(list);
    for (const list of copied.after) await writer.addPage(list);
  } catch (error) {
    // Only decoding shows that the picture inside a file is damaged.
    if (!(error instanceof ImageError)) throw error;
    // The block is named, and not the asset, whose ID may come from the data.
    const path = images.find((file) => file.id === error.image)?.blockId;
    throw renderError(`image.${error.kind}`, path, error.message);
  }
  await writer.finish();
  if (options.clock && document.report.timings) {
    document.report.timings.write = options.clock() - writeStart;
  }
  return { ...document, copied: { before: copied.before.length, after: copied.after.length } };
}

export async function generatePdf(
  template: unknown,
  data: JsonValue,
  options: PdfOptions,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  await writeDocument((chunk) => void chunks.push(chunk.slice()), template, data, options);
  const file = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    file.set(chunk, at);
    at += chunk.length;
  }
  return file;
}

export interface MergeOptions {
  /** The content of `harfbuzzjs/dist/harfbuzz-subset.wasm`. */
  subsetter: Uint8Array;
  metadata?: Omit<PdfMetadata, 'created' | 'modified'>;
  /** The generation time; the engine never reads the clock (adr/0048). */
  now?: Date;
  /** Passwords and permissions for the merged file (adr/0122). */
  encryption?: PdfEncryption;
}

/**
 * Writes the pages of `files`, in order, as they are: one new file with no pages of its own (adr/0104).
 * Every file is read, and every page copied, before the first byte goes to the sink.
 */
export async function mergePdfFiles(
  sink: PdfSink,
  files: readonly Uint8Array[],
  options: MergeOptions,
): Promise<{ pages: number }> {
  const copied = copiedPages({ before: files }, new Set());
  if (copied.before.length === 0)
    throw renderError('pdf.no_page', 'copied.before', 'Nothing to merge.');
  const dates = options.now ? { created: options.now, modified: options.now } : {};
  let writer: ReturnType<typeof createPdfWriter>;
  try {
    writer = createPdfWriter(sink, {
      fonts: [],
      pdfPages: copied.files.map(({ id, data, page }) => ({ id, data, page })),
      subsetter: options.subsetter,
      metadata: { ...options.metadata, ...dates },
      // Every page is an artifact: a structure tree would hold nothing.
      tagged: false,
      ...(options.encryption && { encryption: options.encryption }),
    });
  } catch (error) {
    if (!(error instanceof BackgroundError)) throw error;
    const path = copied.files.find((file) => file.id === error.id)?.path;
    throw renderError(`pdf.${error.kind}`, path, error.message);
  }
  for (const list of copied.before) await writer.addPage(list);
  await writer.finish();
  return { pages: copied.before.length };
}
