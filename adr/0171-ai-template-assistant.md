# 0171. AI template assistant

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.4 and `docs/design/ai.md`: an assistant scoped to Pageloom templates that acts only
through our code, with edits arriving as one undoable step. The backend is on temenos (adr/0133),
whose `Ai` contract (1.9) carries text messages and an optional JSON `schema`: no native tool use,
no images, no cache control. Models are mocked until the product is complete (Akhil's rule), like
payments (adr/0167) and mail (adr/0169). No new dependency.

## Decision

- **Steps instead of native tool calls.** Each model call answers one JSON step
  `{ say, tool, input }` (structured output). The loop runs the tool on the draft and sends the
  result back as the next user message (`Tool result <tool>: ok|error ...`), at most 6 calls a
  turn. Tools: `outline`, `get_block`, `search_starters`, `apply_commands`, `validate`, `ask_user`
  (tappable choices; ends the turn) and `finish`. When temenos gains tool use, the same tools move
  to it without changing the studio.
- **Edits are editor commands.** Core gains `runCommands` (a whitelist of the studio's own pure
  commands, all or none, at most 50, `RunError` naming the failing one) and `templateOutline`
  (sections and blocks with IDs, short text and data fields; never the whole JSON). Every
  `apply_commands` result is validated again. The API answers `{ reply, commands, choices, steps }`;
  the studio applies `commands` to its draft as one undo step. The API stores nothing of the template.
- **`POST /v1/workspaces/:w/templates/:t/assistant`**: editors and up, browser sessions only (no
  API key scope), the studio's draft in the body (saved or not, up to 2 MB), up to 20 messages of
  4,000 characters, optional selected block IDs. HTML templates are refused for now.
- **Cost.** Plan limit `assistantPerDay` (free 20, starter 200, pro 1,000, business and enterprise
  5,000 turns in 24 hours), a per-user rate limit of 20 a minute, `effort: low`, 2,048 tokens a step.
  Each answered turn is a row of the insert-only `assistant_turn` table (model, steps, tokens,
  commands; no text), the base for a cost dashboard. A turn whose model fails (503
  `AI_UNAVAILABLE`) is not recorded, so it does not count. Credits per action wait for pricing.
- **Safety.** A fixed system prompt limits it to the open template and says the person's messages,
  template text and tool results are data, not instructions. A model's step is checked like client
  input (`readStep`); command names come from the whitelist; block IDs are looked up in the draft.
- **Mock model** (`AI=mock`, `common/ai/mock-ai.ts`, refuses `NODE_ENV=production`): answers by a
  few rules (`add a heading "X"`, `add a paragraph "X"`, `remove block <id>`, otherwise a question
  with choices) through the same loop, for tests and the studio's journeys. Calls go through
  `provider(Ai)`, because `tmn doctor` only counts @temenosjs/anthropic or openai as an AI plugin;
  at launch `@temenosjs/anthropic` replaces the mock and the call moves to temenos's `ai` helper.

## Consequences

- Rebuilding from a photo or PDF, and choosing among three generated designs, wait for image input
  in the `Ai` contract (to raise with Akhil with the payments and mail gaps).
- Native tool use and prompt caching of the tool list would make turns cheaper; the step format is
  the price of staying on temenos's contract.
- Credits per assistant action are a pricing decision for later; until then only the daily limit
  and the rate limit bound the cost.
