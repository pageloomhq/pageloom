# 0229. Hindi and Arabic spell check

- Status: accepted
- Date: 2026-12-21

## Context

The studio's spell checker (adr/0197) had dictionaries for English and Portuguese only, though the
studio speaks Hindi and Arabic. No npm package carries Hunspell dictionaries for either language.

## Decision

- Dictionaries: LibreOffice's `hi_IN` (GNU Aspell Hindi word list, GPL-2.0-or-later) and `ar`
  (Ayaspell, taken under the MPL from its GPL/LGPL/MPL tri-licence), pinned to one commit of
  github.com/LibreOffice/dictionaries. Akhil approved both licences (decision card, 2026-12-21).
  They are data files served beside the studio, never compiled into it, so the AGPL/commercial code
  and the GPL word list stay separate works.
- Kept in `apps/web/dictionaries`: `.aff` as is, the word list gzipped (`.dic.gz`, 1.3 and 1.5 MB);
  Vite unzips them and serves `/dictionaries/hi.*` and `/dictionaries/ar.*` like the packaged ones,
  each with its licence. A template in `hi` or `ar` (any region) loads its list on first check.
- Arabic: Ayaspell joins prefixes (و ف, ب ك ل, the article ال) to stems through continuation classes
  that nspell does not follow, so every word with the article failed. `editor/spell-arabic.ts` takes
  off short vowels and tatweel, the prefixes (with لل as ل plus the article), attached pronouns
  (with ت back to ة and ئ/ؤ back to ء) and tanween alif, and a word is right when its whole form or
  one of those stems is in the dictionary. Suggestions are made for the stem, with the prefix put back.
- Words in scripts without capitals are checked: the acronym rule (all capitals) only applies to
  words that have case.

## Consequences

- Hindi uses nspell as it is (about 250 ms to load). Arabic loads in about 350 ms and checks common
  text cleanly; rarer clitic combinations can still be underlined.
- The word lists are old (Hindi 2008) and may miss newer words; people add their own words as before.
