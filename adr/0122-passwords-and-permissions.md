# 0122. Passwords and permissions: AES-256 with random keys per file

- Status: accepted
- Date: 2026-12-16

## Context

PR.12b (1.0). The print spec asks for owner and user passwords and permissions with AES-256. Encryption needs a
random file key, salts and IVs, which breaks "same inputs give identical bytes". The user chose random keys per
file: encrypted output need not be byte-identical, and tests may pass a fixed seed.

## Decision

- **Where:** the PDF writer takes `encryption: { userPassword?, ownerPassword, permissions?, seed? }`
  (`packages/pdf/src/encrypt.ts`). The engine's `PdfOptions` and `MergeOptions` pass it on, and print maps
  `output.password` onto it. Layout and the display list don't change.
- **Format:** standard security handler V 5, R 6, crypt filter AESV3 (ISO 32000-2), in a 1.7 file with Adobe
  extension level 8 in the catalog. Every string and stream is encrypted with the one file key (AES-256-CBC, a
  random IV each, padded), XMP included. The `/Encrypt` dictionary and the trailer `/ID` are written as they are.
- **Keys:** the file key, the four salts, the IVs and the `/Perms` filler come from `crypto.getRandomValues`.
  With `seed` (at least 16 bytes) they come from SHA-256 of the seed and a counter, so a test can compare bytes.
  Hashing and AES use Web Crypto, which every runtime has (portable: no `node:*`).
- **Passwords:** NFKC, then UTF-8 cut to 127 bytes, which is what readers do for plain text. Full SASLprep isn't
  implemented, so passwords with characters SASLprep maps or forbids may not open in every reader. Control
  characters are refused. The owner password must not be empty.
- **Permissions:** `/P` keeps the reserved bits set. `print` sets bits 3 and 12, `modify` 4 and 11, `copy` 5,
  `annotate` 6 and 9. Bit 10 (accessibility) is always set, as PDF 2.0 asks.
- **Checks:** answers of algorithm 2.B match pypdf. Files open in poppler (`pdfinfo`, `pdftotext`) and pypdf
  with the user and owner passwords and are refused with a wrong one.

## Consequences

- Encrypted output differs on every run. Determinism tests skip it or pass a seed. Goldens stay unencrypted.
- The print `merge()` doesn't take a password yet (the engine's `MergeOptions` does).
- Passwords are never logged. They live only in options and in derived keys.
