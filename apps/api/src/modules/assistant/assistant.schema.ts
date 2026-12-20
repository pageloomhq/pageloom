import { errors, t } from 'temenos';

/** Turns of the conversation the studio may send back; older ones are dropped by the studio. */
export const MOST_MESSAGES = 20;

export const AssistantMessage = t.Object({
  role: t.UnionEnum(['user', 'assistant'] as const),
  content: t.String({ minLength: 1, maxLength: 4000 }),
});

export const AssistantBody = t.Object({
  /** The draft as the studio holds it now, saved or not. */
  draft: t.Unknown(),
  /** Oldest first; the last is the person's new message. */
  messages: t.Array(AssistantMessage, { minItems: 1, maxItems: MOST_MESSAGES }),
  /** IDs of the blocks the person has selected, for "make this bold". */
  selection: t.Optional(t.Array(t.String({ maxLength: 64 }), { maxItems: 50 })),
});

export const NamedCommand = t.Object({ command: t.String(), args: t.Unknown() });

export const AssistantReply = t.Object({
  /** What the assistant says to the person. */
  reply: t.String(),
  /** Editor commands to apply to the draft as one undo step; empty when nothing changes. */
  commands: t.Array(NamedCommand),
  /** Tappable answers when the assistant asks a question. */
  choices: t.Array(t.String()),
  /** Model calls the turn took. */
  steps: t.Integer(),
});

export const AssistantError = errors({
  DRAFT_INVALID: [400, 'The draft is not a valid template.'],
  NOT_DESIGNED: [
    400,
    'The assistant edits designed templates; HTML templates are not supported yet.',
  ],
  LAST_NOT_USER: [400, "The last message must be the person's."],
  ASSISTANT_LIMIT: [429, "This workspace has used today's assistant turns."],
});
