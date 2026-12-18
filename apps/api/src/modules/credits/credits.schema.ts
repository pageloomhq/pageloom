import { errors, t } from 'temenos';

export const LedgerEntry = t.Object({
  id: t.String(),
  amount: t.Integer(),
  kind: t.Union([t.Literal('grant'), t.Literal('debit'), t.Literal('refund'), t.Literal('adjust')]),
  source: t.String(),
  note: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
});

export const Credits = t.Object({
  /** Credits left; below zero after a job that ran over, which refuses new generation. */
  balance: t.Integer(),
  plan: t.String(),
  /** The latest changes, newest first. */
  entries: t.Array(LedgerEntry),
});

export const UsageEntry = t.Object({
  source: t.String(),
  templateId: t.Union([t.String(), t.Null()]),
  version: t.Union([t.Integer(), t.Null()]),
  pages: t.Integer(),
  credits: t.Integer(),
  test: t.Boolean(),
  createdAt: t.Date(),
});

export const Grant = t.Object({
  amount: t.Integer({ minimum: 1, maximum: 10_000_000 }),
  /** Why, shown in the ledger. */
  note: t.String({ minLength: 1, maxLength: 200 }),
});

export const CreditsError = errors({
  CREDITS_EXHAUSTED: [
    402,
    'The workspace has too few credits for this; add credits and try again.',
  ],
  PLAN_LIMIT: [403, "The workspace's plan does not allow this."],
  IDEMPOTENCY_KEY_REUSED: [
    422,
    'This Idempotency-Key was used for another request; use a new key for new content.',
  ],
});
