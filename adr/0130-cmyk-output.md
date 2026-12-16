# 0130. CMYK colours and output

- Status: accepted
- Date: 2026-12-16

## Context

PR.14 (1.x). Printers often ask for "CMYK only" files, and designers give brand colours in CMYK. Until now
every colour was sRGB and CMYK JPEGs were refused. Design: `docs/design/print-production.md`, approved by
the user, including the plain (not colour-managed) conversion.

## Decision

- **Display list (format 5):** `Color` is `[r, g, b]` or `[c, m, y, k]`, each 0 to 1; the binary form
  stores the count of parts first. `parseColor`, `toRgb` and `toCmyk` live in `@pageloom/display-list`.
- **Templates:** colours are `#rrggbb` or `cmyk(c m y k)` (parts 0 to 1, up to four decimals), checked by
  the schema pattern and its hand-written checker. **HTML:** `device-cmyk()` (numbers or percentages,
  alpha 0 or 1 only) becomes `cmyk(…)`.
- **PDF:** a CMYK colour is written with `k`/`K`; a gradient with any CMYK stop is a DeviceCMYK shading,
  its other stops converted. CMYK JPEGs are embedded as they are, with `/Decode [1 0 1 0 1 0 1 0]` when
  Adobe's APP14 segment marks inverted inks.
- **CMYK output** (`color: 'cmyk'` in the writer, engine and print `output.color`, CLI `--cmyk`): every
  colour is converted with full black generation (k = 1 − max(r, g, b)); PNG and RGB JPEG samples are
  converted and stored as DeviceCMYK (Flate); grey stays DeviceGray, which prints on the black plate.
- **PDF/A:** our output intent is sRGB, so `output.color: 'cmyk'`, CMYK colours and CMYK pictures are
  refused with PDF/A until the caller can give a CMYK profile.
- **Canvas:** shows CMYK by the plain conversion. PDF readers use a colour profile, so the `print-cmyk`
  golden is left out of the canvas check.

## Not done

ICC profiles, PDF/X, spot colours and overprint.

## Dependency

jpeg-js 0.4.4 (BSD-3-Clause, no dependencies, approved by the user) decodes RGB JPEGs in CMYK output only:
`lib/decoder.js` is imported when a page in CMYK output shows a JPEG, with the image limits passed on.

## Consequences

Display lists of format 4 are no longer read. Documents without CMYK colours or output give the same
bytes as before.
