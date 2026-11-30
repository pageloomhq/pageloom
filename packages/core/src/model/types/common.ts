// Stored shape of template model v2 (docs/design/model.md). Optional properties have a default.
// All lengths are PDF points; colours are hex sRGB.
import type { Block } from './block';

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };

export type Align = 'start' | 'center' | 'end' | 'stretch';
export type VerticalAlign = 'top' | 'middle' | 'bottom';
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Box = { top: number; right: number; bottom: number; left: number };
export type Width = number | `${number}%` | 'auto' | 'fill';

export type GradientStop = { at: number; color: string };

export type Paint =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; angle: number; stops: GradientStop[] }
  | { kind: 'radial'; center: [number, number]; radius: number; stops: GradientStop[] }
  | { kind: 'pattern'; tile: { w: number; h: number }; content: Block[] | { assetId: string } };

export type Fill = Paint;

export type Stroke = {
  width: number;
  paint: Paint;
  dash?: number[];
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
};

export type Border = Partial<Record<Side, Stroke>>;

export type Effect =
  | { kind: 'shadow'; dx: number; dy: number; blur: number; paint: Paint; opacity: number }
  | { kind: 'glow'; radius: number; paint: Paint; opacity: number }
  | { kind: 'blur'; radius: number };

export type ImageSource =
  | { kind: 'asset'; assetId: string }
  | { kind: 'url'; url: string }
  | { kind: 'binding'; path: string };

export type ImageFit = 'contain' | 'cover' | 'stretch' | 'none';

export type ImageAdjust = {
  brightness?: number;
  contrast?: number;
  saturation?: number;
  greyscale?: boolean;
  preset?: string;
};

export type PdfPageRef = { assetId: string; page: number };

/** A literal string or a value read from the data. */
export type Value = string | { binding: string };

export type FormatName =
  | 'text'
  | 'number'
  | 'integer'
  | 'currency'
  | 'percent'
  | 'date'
  | 'time'
  | 'dateTime'
  | 'amountInWords'
  | 'join';

export type FormatOptions = {
  type: FormatName;
  decimals?: number;
  currency?: string;
  locale?: string;
  dateStyle?: 'short' | 'medium' | 'long' | 'full';
  separator?: string;
};

/** A name alone, or an object when options are needed. */
export type Format = FormatName | FormatOptions;
