# 0126. Digital signatures (PAdES)

- Status: accepted
- Date: 2026-12-16

## Context

PR.13 (1.x). The spec asks for PAdES baseline signatures with a certificate and key or a signer callback
(HSM, cloud KMS), and an optional timestamp authority. No dependency is approved for CMS or ASN.1, the pdf
package must stay portable, and output must stay deterministic where it can.

## Decision

- **Where:** `signPdf(bytes, signature)` in `@pageloom/pdf` (`src/sign/`), run after the writer. It signs
  with an incremental update: a new catalog with `/AcroForm << /Fields [...] /SigFlags 3 >>`, page 1 with an
  invisible widget (`/Rect [0 0 0 0]`, `/F 132`), a `/Sig` dictionary (`/Adobe.PPKLite`,
  `/ETSI.CAdES.detached`, `/ByteRange`, `/Contents` with room for the certificates plus 4 KB, 12 KB more
  with a timestamp) and a classic xref section with `/Prev`. The original bytes stay as they are.
- **CMS:** our own DER code (`der.ts`, `cms.ts`): a detached SignedData with SHA-256, the signed attributes
  contentType, messageDigest and signingCertificateV2 (no signingTime: PAdES puts the claimed time in
  `/M`), the certificates given (a PEM may carry the chain) and one SignerInfo.
- **Keys:** RSA (PKCS #1 v1.5) and ECDSA on P-256, P-384 and P-521 through WebCrypto. Keys may be PKCS #8,
  PKCS #1 or SEC 1, in DER or PEM; encrypted keys are refused. A signer callback gets the SHA-256 of the
  signed attributes and returns the signature (an ECDSA one as DER or r || s). Every signature is checked
  against the certificate before it is written, so a wrong key or signer fails at once.
- **Time:** `/M` is `output.createdAt`, never the clock; without it there is no `/M`. RSA signing is
  deterministic, so signed RSA output is byte-identical; ECDSA is not.
- **Timestamps (B-T):** the caller's `signature.timestamp(request)` sends an RFC 3161 TimeStampReq and
  returns the TimeStampResp; we check the status and that the token's imprint is the signature's hash, and
  add it as an unsigned attribute. Print opens no connection, so `timestampUrl` is refused until the
  SSRF-safe fetcher exists.
- **Print:** `printTo` holds a signed file until it is signed, then writes it (memory is the file size).
  Certificate and key problems are `print.invalid_options` at `output.signature.certificate` or `.key`; a
  failing timestamp or a signer callback whose signature does not verify is the new
  `output.signature_failed`. A signature with `output.password` is refused for now: the update would need
  the file's encryption keys. PDF/A-2b and 3b files may be signed (veraPDF passes). The CLI takes
  `--sign-cert`, `--sign-key` and `--sign-reason`.

## Consequences

- Checked with poppler's `pdfsig` (valid), `openssl cms -verify` and veraPDF; the tests build self-signed
  certificates with WebCrypto, so no key is committed.
- Later: visible signatures, certification (DocMDP), B-LT (DSS with OCSP and CRLs), signing encrypted files,
  and `timestampUrl` through the SSRF-safe fetcher.
