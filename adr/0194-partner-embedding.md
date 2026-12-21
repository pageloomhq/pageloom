# 0194. Partner embedding with short-lived embed tokens

- Status: accepted
- Date: 2026-12-21

## Context

5.13b asks for the designer inside a partner's own product: their customer edits a template on the
partner's page without a Pageloom account. Akhil chose (card, 2026-12-21) an iframe of the studio
opened with a short-lived embed token, over an npm component signed in with the partner's API key.

## Decision

- **Sessions.** `POST /v1/workspaces/:w/embed-sessions` (content writers, or API keys with the
  `templates` scope) takes `{templateId, origin, ttlSeconds (60-3600, default 900), theme}` and
  answers the session with a one-time `token` (`pl_embed_...`) and a `url`
  (`STUDIO_URL/embed/<w>/<t>#token=<token>`). The partner's server calls it; the key never reaches a
  browser. `DELETE .../embed-sessions/:id` revokes. Both are audited (`embed_session.created`,
  `embed_session.revoked`). Table `embed_session` (migration 0026): SHA-256 of the token only,
  creator, origin, theme, expiry; RLS by tenant plus a lookup-by-hash policy (`app.embed_hash`), as
  public links and API keys do.
- **The token acts as its creator, narrowed.** It is read by the API key lookup (`pl_embed` prefix):
  creator's user, scopes `read` and `templates`, and `data.embed {sessionId, templateId}`. The
  workspace guard then refuses (404) any route with another `:templateId`, and any route without one
  unless it opts in with `workspaceAccess(..., { embed: true })`: fonts and assets (what the editor
  loads and uploads) and the design-check settings. `notEmbedded` closes caller-wide routes
  (`GET /v1/workspaces`, `GET /v1/key`). With scopes `read`/`templates` it cannot generate, publish
  settings it lacks, make keys or new sessions. Revoked, expired or creator-less sessions answer 401.
- **Origin.** Only a bare `https://` origin (or `http://localhost`/`127.0.0.1`) is accepted. The
  embed page shows the editor only when it is framed and the framing page's origin
  (`location.ancestorOrigins`, else `document.referrer`) is the session's; it posts messages only to
  that origin and takes messages only from it.
- **Token travel.** The token is in the URL fragment (never sent to a server or logged), removed
  from the address bar once read, and sent as `Authorization: Bearer` with `credentials: 'omit'`
  from the page and the engine worker (`auth` message). Fonts and pictures the page would load by
  URL (font previews, asset thumbnails, downloads) are fetched with the token as blob URLs.
- **Studio.** Route `/embed/$workspaceId/$templateId` (no shell, no session) renders the same
  `TemplateEditor` inside an `EmbeddingContext`: no back link, no Publish, no Assistant or Review
  tabs; theme `accent`, `accentText`, `radius`, `mode`; a small "Made with Pageloom" link unless
  `hideBranding`. Events to the partner: `pageloom:ready`, `pageloom:saved {revision}`,
  `pageloom:error`; the partner may send `pageloom:token` to swap in a new session's token before
  the old one expires. `/embed.js` (`Pageloom.mount(element, {url, onReady, onSaved, onError})`)
  is the loader.

## Consequences

- No new sign-in path or account for the partner's customers; everything they change is audited as
  the session's creator, through the same routes and limits.
- Gaps: framing is checked by the page, not by a `Content-Security-Policy: frame-ancestors` header
  per session (the studio is static files; a host that serves `/embed/*` could add it); plan gating
  of embedding (`can(plan, 'embedding')`) waits for pricing; the `hideBranding` option is not tied
  to a plan yet; no npm wrapper beyond `/embed.js`.
