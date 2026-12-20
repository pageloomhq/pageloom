import { errors, t } from 'temenos';

export const StarterSummary = t.Object({
  id: t.String(),
  name: t.String(),
  description: t.String(),
  category: t.String(),
  tags: t.Array(t.String()),
  /** The document kind, the same in every style (adr/0165). */
  layout: t.String(),
  /** The style's name, such as `Swiss`. */
  style: t.String(),
  /** Page size of the first section, for the gallery's thumbnail frame. */
  page: t.Object({ width: t.Number(), height: t.Number() }),
});

export const StarterDetail = t.Composite([
  StarterSummary,
  t.Object({
    template: t.Record(t.String(), t.Unknown(), {
      description: 'The starter as model v2 JSON, with its data schema and sample data.',
    }),
  }),
]);

export const StarterParams = t.Object({ starterId: t.String({ maxLength: 60 }) });

export const StarterError = errors({
  STARTER_NOT_FOUND: [404, 'There is no starter with this ID.'],
});
