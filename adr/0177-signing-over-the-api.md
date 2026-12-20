# 0177. Signing over the API: the key comes with the request

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.7 ends with PAdES signatures. `@pageloom/pdf` signs a finished file (adr/0126) and
`@pageloom/print` exposes it, but the API had no way to sign. Signing needs a private key. Keeping
customers' keys (encrypted columns, a KMS, an HSM, rotation, access audits) is a security product of
its own and a hard-to-reverse choice. The 5.7b `signature` block makes an empty signature field
that a signer should be able to fill.

## Decision

- `pdf.signature` on a direct generate (`POST .../generate`, and the HTML route that streams the same
  way): `certificate` (PEM, chain allowed), `privateKey` (unencrypted PEM; schema `secret: true` and
  the name `privateKey` are both redacted by temenos's logger), `reason`, `location`, `field` and
  `timestampUrl`. The key is used for this request only and is **stored nowhere**.
- Jobs refuse `pdf.signature` (422 `OUTPUT_INVALID`): a job's body is kept until it runs.
- Order: the signer is checked first (`checkSigner`: read the certificate, import the key, sign and
  verify a test digest), the timestamp URL is checked as a public https address, and a password is
  refused, all before rendering or charging. A signed file is kept whole, signed, then sent (no
  streaming). If signing fails after the hold (a named field that does not exist, a timestamp
  authority that does not answer), the credits go back: 422 `OUTPUT_INVALID`, or 502
  `TIMESTAMP_FAILED` for the authority.
- The timestamp request (RFC 3161, PAdES B-T) goes through `safeFetch` (at most 64 KiB, 10 s).
- `signPdf` takes `field`: the name of an empty `/FT /Sig` field that is its own widget; it gets
  `/V` and keeps its place and tag. Without it, an invisible field is added on page 1 as before.
  A field that is signed already, is not a signature field or does not exist is refused.
- The signing time is the request's render time.

## Consequences

- Customers who sign send their key over TLS with each request; nothing is kept. Bulk signing,
  stored workspace certificates and remote signers (KMS, HSM, cloud signing services) are open and
  need their own decision; they would fit `PdfSignerFn`.
- A signed response has a Content-Length and arrives at once instead of streaming.
- Signing a field gives a visible signature location; the signature has no drawn appearance yet.
