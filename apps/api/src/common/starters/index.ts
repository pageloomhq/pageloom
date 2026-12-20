// The starter templates the studio offers for a new template (build item 4.12, adr/0163). Each is built
// with the template builder, so it is valid and canonical; tests lay each out with its sample data.
import { certificate } from './certificate';
import { invoice } from './invoice';
import type { Starter } from './kit';
import { letter } from './letter';
import { packingSlip } from './packing-slip';
import { quote } from './quote';
import { receipt } from './receipt';

export type { Starter } from './kit';

export const STARTERS: readonly Starter[] = [
  invoice,
  quote,
  receipt,
  letter,
  certificate,
  packingSlip,
];

export const starterById = (id: string): Starter | undefined => STARTERS.find((s) => s.id === id);
