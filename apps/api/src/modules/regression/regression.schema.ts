import { t } from 'temenos';

const Note = t.Object({ code: t.String(), message: t.String(), path: t.Optional(t.String()) });

const Side = t.Object({
  pages: t.Integer(),
  pageHashes: t.Array(t.String(), {
    description: "SHA-256 of each page's display list: equal hashes draw equal pages.",
  }),
  warnings: t.Array(Note, { description: 'Engine warnings and design check issues.' }),
  errors: t.Array(t.Composite([Note, t.Object({ stage: t.String() })]), {
    description:
      'Why the set could not be laid out (invalid data, missing fonts...); then there are no pages.',
  }),
});

export const SchemaChange = t.Object({
  code: t.String(),
  path: t.String({ description: 'Data path such as `items[].qty`; `""` for the data itself.' }),
  message: t.String(),
  breaking: t.Boolean({
    description: 'Data the old schema accepted may be refused by the new one.',
  }),
});

const Pin = t.Object({ version: t.String(), profile: t.String() });

export const Regression = t.Object({
  draftRevision: t.Integer({
    description: 'The draft revision compared; publish refuses a later one only if it changed.',
  }),
  against: t.Optional(
    t.Object(
      { number: t.Integer(), engineVersion: t.String(), profile: t.String() },
      {
        description: 'The published version compared; absent when nothing is published.',
      },
    ),
  ),
  schema: t.Object({ changes: t.Array(SchemaChange), breaking: t.Boolean() }),
  engine: t.Object({
    from: t.Optional(Pin),
    to: Pin,
    notes: t.Array(t.String(), {
      description: 'What publishing again changes in the engine, in words.',
    }),
    sets: t.Array(
      t.Object({
        id: t.String(),
        name: t.String(),
        changedPages: t.Array(t.Integer()),
        pagesBefore: t.Integer(),
        pagesAfter: t.Integer(),
      }),
      {
        description:
          'When the compatibility profile changes: the published version laid out with its profile and with the latest, set by set.',
      },
    ),
  }),
  sets: t.Array(
    t.Object({
      id: t.String(),
      name: t.String(),
      before: t.Optional(Side),
      after: Side,
      changedPages: t.Array(t.Integer(), {
        description: 'Page numbers, from 1, that draw differently or are on one side only.',
      }),
      newWarnings: t.Array(Note),
      goneWarnings: t.Array(Note),
    }),
  ),
});

export const RegressionBody = t.Optional(
  t.Object({
    against: t.Optional(
      t.Integer({ minimum: 1, description: 'A published version number; the latest if left out.' }),
    ),
  }),
);
