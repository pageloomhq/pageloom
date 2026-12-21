# 0222. E-signature requests

- Status: accepted (built while Akhil was away; choices listed for his review)
- Date: 2026-12-21

## Context

Phase 7 lists an e-signature workflow: send a filled document to people, collect their signatures,
and keep a signed copy with a record of who signed. Signatures given are drawn by the engine from the
data (adr/0221). Mail is mocked until the product is complete; no outside signing provider is used.

## Decision

- `POST /v1/workspaces/:w/templates/:t/signing-requests` with the data, a name and 1 to 10 signers,
  each naming the signature blocks (their data paths) they sign; a block has at most one signer.
  Signers are asked one after another (`sequential`, default) or all at once (`parallel`). Requests
  stay open 30 days by default (1 to 365).
- Billing: the data is checked and the document rendered before anything is charged; the request is
  charged once, one credit per page, when it is made (a test key: free, marked TEST). Showing the
  document to signers and making the signed copy are free.
- Links: each signer gets a `ps_` token (32 random bytes) when they are asked; only its SHA-256 is
  stored, and a `signing_signer_lookup` policy lets a transaction that sets `app.signing_hash` see
  that one row. The token is mailed (mock) and answered once in `links`. The studio page is
  `/s/<token>`.
- Signing: the signer agrees to sign electronically (`consent: true`) and gives a typed name or drawn
  strokes. The signature is kept on the signer's row and put into the data at their fields when the
  document is rendered. In turn, the next signer is then asked. When everyone has signed the request
  is completed; the signer's link then serves the signed copy. Declining closes the request for all.
- The signed copy is rendered on request from the pinned version, the data and the signatures, at the
  completion time (same inputs, same bytes), followed by a "Signing record" page: the request, each
  signer's name and email, when and how they signed.
- Audit: `signing.created`, `signing.canceled` by the member; `signing.signed`, `signing.completed`
  and `signing.declined` as the system, with the request's IP in the audit log as usual.

## Left for later (for review)

- A cryptographic seal: the PAdES signing of adr/0177 needs a certificate; signing the completed copy
  with a workspace certificate needs key storage (a security decision).
- Reminders, changing a signer, and mail to everyone on completion (tokens are not kept, so only the
  last signer's mail carries a link; members download the copy from the studio or API).
- A plan feature gate for e-signature, and an approval step before sending.
