# 0172. Studio languages and right-to-left layout

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.5: a translated studio, a right-to-left studio, and multi-language templates. This ADR
covers the studio (5.5a dashboard, 5.5b editor); multi-language templates change the model and get
their own ADR. The first-load budget is 150 KB and close to full, and new dependencies need approval.

## Decision

- **Own formatter, no dependency.** `apps/web/src/i18n` has `t(key, english, values)`: English lives
  in the code beside a stable key (gettext style), so English needs no catalogue and nothing breaks
  when a key is untranslated. Messages take `{name}` values and ICU-style plurals
  (`{n, plural, =0 {...} one {# x} other {...}}`) with `Intl.PluralRules` and `Intl.NumberFormat`;
  the parser reads braces by hand (no RegExp on messages). No select or nested messages.
- **Catalogues.** One JSON file per language (`hi.json`, `pt-BR.json`, `ar.json`), each a lazy chunk
  loaded before the first render (`loadLocale()` in `main.tsx`); English is never downloaded twice.
  The language comes from `localStorage['pageloom.locale']`, else the browser's languages, else
  English. Picking a language (Language menu in the top bar and on sign-in) saves it and reloads the
  page, so no component needs to re-render on a change and module constants are never stale.
- **Checked in CI.** `scripts/i18n.ts` finds every `t('key', 'English')` in the code; the web tests
  fail when a key has two English texts, a catalogue misses or keeps an unknown key, or a
  translation's `{values}` differ from the English. `bun scripts/i18n.ts --missing <locale>` lists
  untranslated texts for translators.
- **Right to left.** `loadLocale()` sets `<html lang dir>`. The studio and `@pageloom/ui` use logical
  classes (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `border-s/e`, `text-start/end`) and flip
  direction icons with `rtl:-scale-x-100`. Dates, numbers, money and relative times use the chosen
  language through `Intl`.
- **First languages:** English, Hindi, Brazilian Portuguese and Arabic (the right-to-left check).

## Consequences

- Every new studio text must go through `t()`; the catalogue test fails until translations land, so
  a change adding texts also adds them to each catalogue.
- API error messages are still English; a later step can send `Accept-Language`.
- 5.5b: the editor (toolbars, panels, dialogs, formula palettes, screen-reader messages and new
  blocks' starting text) uses `t()` too. Built-in style names stay English in templates (they are
  IDs) and are shown translated (`styleName`). Code never finds elements by their (translated)
  `aria-label`: F6 regions and the format bar carry `data-region`. The ui kit's own texts live in
  its `uiText` object, which the studio fills before the first render.
- Engine and API messages (design check, layout errors) are still English.
