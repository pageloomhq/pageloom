// The life of a block plugin (docs/design/contracts.md, section 5). The engine knows plugins only
// through the registry it is given.
import type {
  Block,
  BlockBase,
  Decimal,
  Format,
  JsonValue,
  LintIssue,
  LintSeverity,
  PageloomError,
  Style,
  TemplateDocument,
} from '@pageloom/core';
import type { DisplayCommand, Point, StructureRole } from '@pageloom/display-list';
import type { TSchema } from '@sinclair/typebox';
import type { ProfileSwitches } from '../profile';
import type { BreakOpportunity, LayoutBox } from './layout';
import type { PreparedResources, ResourceRequest } from './resources';
import type { ResolvedStyle, TextBeside, TextService } from './text';

export type { TSchema };

/** A block as it is stored: built-in blocks keep their properties beside `t`. */
export type StoredBlock = BlockBase & { t: string };

export type ValidationIssue = PageloomError & { severity: LintSeverity };

/**
 * What a block shows of the data and the template's computed values (adr/0037). A path is dotted,
 * and may start with a computed name.
 */
export interface ValueReader {
  /** The text at a path, formatted if a format is given. */
  text(path: string, format?: Format): string;
  /** The items of the list at a path. */
  list(path: string): readonly unknown[];
  /** The number at a path, exactly; nothing is `null`, and anything else an error (adr/0074). */
  number(path: string): Decimal | null;
  /** Whether a condition holds, as `when` reads it. Nothing does not. */
  condition(source: string, path: string): boolean;
  /**
   * A reader for each item of the list at a path, as the children of a repeat read theirs: a name is
   * looked for in the item first, then outside it, and `$index`, `$first`, `$last` and `$count` say
   * where it stands (adr/0071).
   */
  eachItem(path: string): readonly ValueReader[];
}

export interface ValidationContext {
  /** The data the block can read. */
  data: JsonValue;
  values: ValueReader;
  /** Where the block is in the template. */
  path: string;
}

export interface Constraints {
  /** In points. */
  maxWidth: number;
  maxHeight?: number;
}

export interface Measurement {
  /** Narrowest and widest useful widths. */
  min: number;
  max: number;
  /** Height at the widest width that fits the constraints, if it is cheap to know. */
  height?: number;
}

export interface MeasureContext {
  /**
   * The switches of the compatibility profile in use (adr/0056). A fix that changes the layout of
   * existing templates reads one here, so that older profiles keep the old behaviour.
   */
  switches: Readonly<ProfileSwitches>;
  /** The data the block can read. */
  data: JsonValue;
  values: ValueReader;
  /** This block's style. */
  style: ResolvedStyle;
  resolveStyle(style: string | Style, base?: ResolvedStyle): ResolvedStyle;
  text: TextService;
  resources: PreparedResources;
  /** The size of blocks held inside this one, taken together. */
  measureChildren(blocks: readonly Block[], constraints: Constraints): Measurement;
}

export interface LayoutContext extends MeasureContext {
  /**
   * The height for content on a page of the section, inside its margins, header and footer: the
   * least of its pages. Absent in a header or footer (adr/0044).
   */
  pageRoom?: number;
  /** The height of the frame this block stands in, if it was given one (adr/0044). */
  frameHeight?: number;
  /**
   * Lays out blocks held inside this one, each in a frame of that height if one is given. Text of
   * paragraphs and headings among them wraps around what `beside` describes (adr/0220). With
   * `from`, a paragraph or heading sets only its text from that UTF-16 offset on, as the part of it
   * continued in a linked frame (adr/0225).
   */
  layoutChildren(
    blocks: readonly Block[],
    width: number,
    frameHeight?: number,
    beside?: TextBeside,
    from?: number,
  ): LayoutBox[];
  /**
   * Divides a box that `layoutChildren` made, or a part of one, at one of its opportunities, through
   * its own plugin, as the paginator does (adr/0073). A box that cannot be divided is an error.
   */
  split(box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox];
}

export interface DrawContext {
  /** Top-left corner of the box: positions in commands are measured from the page. */
  origin: Point;
  emit(command: DisplayCommand): void;
}

/** The part of a parsed HTML element a plugin may read. Kept here: the engine cannot use `html`. */
export interface HtmlElement {
  /** Lower-case tag name. */
  tag: string;
  attributes: Readonly<Record<string, string>>;
  children: readonly (HtmlElement | string)[];
}

export interface HtmlContext {
  /** Reports something that is left out, as `html.unsupported`. */
  skip(message: string): void;
}

/**
 * Blocks reach a plugin with their `field`, `pageNumber` and `pageCount` runs already replaced by
 * text runs, so only the engine reads data and page numbers into text. A custom block's own
 * properties therefore cannot show page numbers.
 *
 * `B` is the plugin's block and `C` what its boxes are drawn from. The resources that `resources`
 * asks for are loaded before measuring starts, so every method is synchronous.
 */
export interface BlockPlugin<B extends StoredBlock, C = unknown> {
  apiVersion: 1;
  /**
   * The block holds blocks, which it sets with `layoutChildren`. The engine resolves, checks and
   * fills each of them as it does the blocks of a section (adr/0040). `true`: its `children` are
   * the blocks. `'items'`: each of its `children` has a `block`, and shows one block or none
   * (adr/0044). `'cells'`: the `blocks` of each cell of its `rows`, a cell covered by a merge being
   * `null` (adr/0072).
   */
  holdsChildren?: true | 'items' | 'cells';
  type: string;
  version: number;
  schema: TSchema;
  /** A new block's own properties. */
  defaults: Omit<B, keyof BlockBase | 't'>;
  /** Turns a block stored by version `from` into a current one. */
  migrate?(block: unknown, from: number): B;
  /** Configuration and data checks. */
  validate(block: B, ctx: ValidationContext): ValidationIssue[];
  /** Data paths the block reads. */
  dataPaths(block: B): string[];
  resources?(block: B, data: JsonValue, values: ValueReader): ResourceRequest[];
  measure(block: B, ctx: MeasureContext, constraints: Constraints): Measurement;
  /** Boxes, break opportunities and keep rules; positions are set by the caller. */
  layout(block: B, ctx: LayoutContext, width: number): LayoutBox<C>;
  /** Divides a box at one of its opportunities. Only for blocks that can be split. */
  fragment?(
    box: LayoutBox<C>,
    at: BreakOpportunity,
    ctx: LayoutContext,
  ): [LayoutBox<C>, LayoutBox<C>];
  /**
   * Paints the box's own backgrounds, shapes and images with commands; nothing is measured or laid
   * out here. The engine then draws the box's text lines, then its child boxes.
   */
  draw(box: LayoutBox<C>, ctx: DrawContext): void;
  /** The block's role in the document structure. `Artifact` marks content to be skipped. */
  tags(block: B): StructureRole;
  /** The description a screen reader reads for the block, where its role is `Figure`. */
  alt?(block: B): string | undefined;
  /**
   * What `draw` paints is background, border and the like, not content: it is marked as an
   * artifact, which screen readers skip (adr/0049).
   */
  decorative?: true;
  lint?(block: B, doc: TemplateDocument): LintIssue[];
  fromHtml?(element: HtmlElement, ctx: HtmlContext): B | null;
}

/** The plugins an engine is given at start-up. */
export interface PluginRegistry {
  get(type: string): BlockPlugin<StoredBlock> | undefined;
}
