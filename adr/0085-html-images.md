# 0085. HTML images through assets

- Status: accepted
- Date: 2026-12-15

## Context

Item N2 (layout), second slice: `img`. The engine draws images from assets only (ADR 0046; web addresses and
inline data are not built), and every fetch must go through the SSRF-safe fetcher, which `packages/html` cannot
reach: it is portable and fetches nothing.

## Decision

- **Sources.** `src="asset:<id>"` names an asset directly. Any other source goes to the caller's
  `options.images(src)`, which returns an asset ID or nothing; the print package will fetch, check and store
  images there before converting. Sources with no asset are left out and reported by scheme (`image source https:`,
  `image source data:`, `image source path`).
- **Alone on a line** (only images and spaces in an inline run, or an image as a flex item): an image block, placed
  by the surrounding `text-align`. With a width (CSS points or percentage, or the `width` attribute in pixels) it
  stands in a row of that width, with empty growing stacks beside it to centre it or set it at the end. Like any
  image block it is never set larger than its pixels at 96 to the inch.
- **In text:** an image run, whose height comes from CSS `height` or the `height` attribute; without one it is
  left out and reported, since the converter cannot read the file's size.
- `alt` passes on; an image with none is decoration. `height` elsewhere than on an image is reported.

## Consequences

- New corpus page `notice.html` (A5) with a logo in a flex masthead, an inline logo and a centred photo, and
  `tests/corpus/html/assets` for its pictures.
- Not yet: SVG, `object-fit`, images that float.
