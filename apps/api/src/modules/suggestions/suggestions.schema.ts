import { errors, t } from 'temenos';

const Status = t.Union([
  t.Literal('open'),
  t.Literal('accepted'),
  t.Literal('rejected'),
  t.Literal('withdrawn'),
]);

export const Suggestion = t.Object({
  id: t.String(),
  templateId: t.String(),
  /** The draft revision it was made from; it can be accepted only while the draft is still that. */
  baseRevision: t.Integer(),
  summary: t.String(),
  status: Status,
  authorId: t.Union([t.String(), t.Null()]),
  authorName: t.Union([t.String(), t.Null()]),
  decidedBy: t.Union([t.String(), t.Null()]),
  decidedAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
  /** Whether the draft has been saved since it was made (it must be suggested again). */
  stale: t.Boolean(),
});

const Change = t.Object({
  kind: t.Union([
    t.Literal('added'),
    t.Literal('removed'),
    t.Literal('changed'),
    t.Literal('moved'),
    t.Literal('settings'),
  ]),
  blockId: t.Optional(t.String()),
  t: t.Optional(t.String()),
  area: t.Optional(t.String()),
  before: t.Optional(t.String()),
  after: t.Optional(t.String()),
});

/** One suggestion with its draft and what it changes in the draft it was made from. */
export const SuggestionDetail = t.Composite([
  Suggestion,
  t.Object({
    draft: t.Record(t.String(), t.Unknown()),
    /** Against the current draft: what accepting would change. */
    changes: t.Array(Change),
  }),
]);

export const NewSuggestion = t.Object({
  template: t.Record(t.String(), t.Unknown()),
  baseRevision: t.Integer({ minimum: 1 }),
  summary: t.String({ minLength: 1, maxLength: 500 }),
});

export const SuggestionTemplateParams = t.Object({
  workspaceId: t.String(),
  templateId: t.String(),
});
export const SuggestionParams = t.Object({ workspaceId: t.String(), suggestionId: t.String() });

export const SuggestionError = errors({
  SUGGESTION_NOT_FOUND: [404, 'Suggestion not found'],
  SUGGESTION_CLOSED: [409, 'This suggestion was already accepted, rejected or withdrawn.'],
  SUGGESTION_STALE: [409, 'The draft changed since this suggestion was made; suggest it again.'],
  NO_CHANGES: [400, 'The suggestion changes nothing.'],
  TOO_MANY_SUGGESTIONS: [409, 'This template has as many open suggestions as it may have.'],
});
