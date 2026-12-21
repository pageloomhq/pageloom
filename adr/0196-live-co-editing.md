# 0196. Live co-editing with Yjs, relayed by the API

- Status: accepted
- Date: 2026-12-21

## Context

5.9 asks for co-editing. Akhil approved `yjs` and `y-protocols` (card, 2026-12-21). The draft is
saved through `PUT .../draft` with a revision check (409 `DRAFT_CHANGED`), so two people editing the
same template used to collide.

## Decision

- **Document.** `apps/web/src/editor/live-doc.ts` maps the template to a Yjs document: top-level
  fields and section fields are JSON values (last change wins), each section's body is a Y.Array of
  blocks by ID (adds, removes and moves by different people all survive; two changes to one block:
  the last wins). A shared `state.revision` holds the last saved draft revision.
- **Relay, no server document.** `apps/api/src/modules/live` is a temenos WebSocket route,
  `/v1/workspaces/:w/templates/:t/live` (members with a session; API keys and embed tokens cannot
  open it), in the template's room, with presence. Frames `{kind: update | awareness | hello,
  data: base64}` (at most 512 KiB, 120 per 10 s) are relayed to the room's other sockets; the server
  never reads them. Viewers' `update` frames are refused (`LIVE_READ_ONLY`); they follow along and
  keep suggesting. Rooms span instances with `@temenosjs/redis`.
- **Joining.** A newcomer sends `hello` with its state vector; peers answer with what it lacks.
  With no answer in 700 ms it puts in the draft it loaded, under a client ID taken from a hash of the
  draft's JSON, so two people arriving together with the same draft make identical items, which Yjs
  keeps once.
- **Saving.** Still `PUT .../draft`, by one editor: the lowest Yjs client ID among those who may
  edit (awareness). It writes the revision it saved into the document; others follow it and stop
  showing unsaved changes. A tab that loses the socket saves its own changes until it is back.
- **Editor.** `editor/live.ts` is a lazy chunk (Yjs is not in the first load), started once the
  editor is ready (not when embedded). Remote changes replace the template (`applyRemote`) and start
  the undo history again; the top bar shows who is here. The dev proxy, the self-host web image and
  the e2e server pass WebSocket upgrades on.

## Consequences

- No new server state or table; a room with nobody in it is gone, and the saved draft is the truth.
- Gaps: text inside one block does not merge (whole-block last write wins; Y.Text per paragraph
  later); undo is cleared by others' changes (Y.UndoManager later); no remote cursors or selections
  on the page yet (awareness carries only who is here); embedded editors do not join (a browser
  WebSocket cannot carry the embed token's header); a newcomer with an older draft than the room
  gets the room's copy, but two newcomers with different drafts and no peers would both seed.
