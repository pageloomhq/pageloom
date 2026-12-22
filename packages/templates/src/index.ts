// Starter templates as code (build item 4.16, adr/0165, docs/specs/templates-as-code.md): every layout
// with every style. The API's starters and `scripts/build-templates.ts` both read `starters()`.
import { canonicalTemplate, type TemplateDocument } from '@pageloom/core';
import { invoiceSamples } from './data/invoice';
import { letterSamples } from './data/letter';
import { packingSlipSamples } from './data/packing-slip';
import { quoteSamples } from './data/quote';
import { type Category, kit, type Layout, type TemplateStyle } from './kit';
import { certificate } from './layouts/certificate';
import { invoice } from './layouts/invoice';
import { letter } from './layouts/letter';
import { packingSlip } from './layouts/packing-slip';
import { quote } from './layouts/quote';
import { receipt } from './layouts/receipt';
import { classic } from './styles/classic';
import { quietLuxury } from './styles/quiet-luxury';
import { swiss } from './styles/swiss';

export type { Category, Kit, Layout, Samples, TemplateStyle } from './kit';
export { f, kit, money, p, t } from './kit';

/** The default style first. */
export const STYLES: readonly TemplateStyle[] = [classic, swiss, quietLuxury];

export const LAYOUTS: readonly Layout[] = [
  { ...invoice, samples: invoiceSamples },
  { ...quote, samples: quoteSamples },
  receipt,
  { ...letter, samples: letterSamples },
  certificate,
  { ...packingSlip, samples: packingSlipSamples },
];

export interface Starter {
  /** `invoice` with the default style, `invoice-swiss` with another. */
  id: string;
  name: string;
  description: string;
  category: Category;
  tags: string[];
  layout: string;
  /** The style's name, such as `Swiss`. */
  style: string;
  template: TemplateDocument;
}

const SET_NAMES = { long: 'Long', rtl: 'Right to left' } as const;

/** One layout in one style: its template with the layout's extra sample sets, canonical. */
export function starterOf(layout: Layout, style: TemplateStyle): Starter {
  const template = layout.template(kit(style));
  const sets = Object.entries(layout.samples)
    .filter(([, data]) => data !== undefined)
    .map(([id, data]) => ({ id, name: SET_NAMES[id as keyof typeof SET_NAMES], data }));
  return {
    id: style.id ? `${layout.id}-${style.id}` : layout.id,
    name: layout.name,
    description: layout.description,
    category: layout.category,
    tags: layout.tags,
    layout: layout.id,
    style: style.name,
    template: canonicalTemplate({
      ...template,
      ...(sets.length > 0 && { sampleSets: sets }),
    } as TemplateDocument),
  };
}

let built: readonly Starter[] | undefined;

/** Every layout in every style, layouts in order, the default style first. */
export function starters(): readonly Starter[] {
  built ??= LAYOUTS.flatMap((layout) => STYLES.map((style) => starterOf(layout, style)));
  return built;
}

export const starterById = (id: string): Starter | undefined => starters().find((s) => s.id === id);
