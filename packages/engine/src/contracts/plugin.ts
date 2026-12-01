// The life of a block plugin (docs/design/contracts.md, section 5). The engine knows plugins only
// through the registry it is given.
import type {
  BlockBase,
  JsonValue,
  LintIssue,
  LintSeverity,
  PageloomError,
  TemplateDocument,
} from '@pageloom/core';
import type { DisplayCommand, Point, StructureRole } from '@pageloom/display-list';
import type { TSchema } from '@sinclair/typebox';
import type { BreakOpportunity, LayoutBox } from './layout';
import type { ResourceProvider } from './resources';

export type { TSchema };

/** A block of a plugin's type, with its own properties. */
export type PluginBlockOf<P> = BlockBase & { t: string; props: P };

export type ValidationIssue = PageloomError & { severity: LintSeverity };

export interface ValidationContext {
  /** The data the block can read. */
  data: JsonValue;
  /** Where the block is in the template. */
  path: string;
}

export interface MeasureContext {
  resources: ResourceProvider;
  /** The data the block can read. */
  data: JsonValue;
}

export interface LayoutContext extends MeasureContext {
  /** Lays out blocks held inside this one. */
  layoutChildren(blocks: readonly BlockBase[], width: number): LayoutBox[];
}

export interface DrawContext {
  /** Top-left corner of the box on the page: positions in commands are from the page. */
  origin: Point;
  emit(command: DisplayCommand): void;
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

export interface BlockPlugin<P> {
  apiVersion: 1;
  type: string;
  version: number;
  schema: TSchema;
  defaults: P;
  /** Turns properties stored by version `from` into current ones. */
  migrate?(props: unknown, from: number): P;
  /** Configuration and data checks. */
  validate(block: PluginBlockOf<P>, ctx: ValidationContext): ValidationIssue[];
  /** Data paths the block reads. */
  dataPaths(block: PluginBlockOf<P>): string[];
  measure(block: PluginBlockOf<P>, ctx: MeasureContext, constraints: Constraints): Measurement;
  /** Boxes, break opportunities and keep rules; positions are set by the caller. */
  layout(block: PluginBlockOf<P>, ctx: LayoutContext, width: number): LayoutBox;
  /** Divides a box at one of its opportunities. Only for blocks that can be split. */
  fragment?(box: LayoutBox, at: BreakOpportunity, ctx: LayoutContext): [LayoutBox, LayoutBox];
  /** Emits drawing commands only: nothing is measured or laid out here. */
  draw(box: LayoutBox, ctx: DrawContext): void;
  /** The block's role in the document structure. */
  tags(block: PluginBlockOf<P>): StructureRole;
  lint?(block: PluginBlockOf<P>, doc: TemplateDocument): LintIssue[];
  fromHtml?(element: HtmlElement, ctx: HtmlContext): PluginBlockOf<P> | null;
}

/** The plugins an engine is given at start-up. */
export interface PluginRegistry {
  get(type: string): BlockPlugin<unknown> | undefined;
}
