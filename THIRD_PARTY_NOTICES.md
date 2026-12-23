# Third-party notices

Code copied from other projects, with its licence and copyright notice, is listed here. Nothing is listed yet.

## Spelling dictionaries (studio)

The studio serves these Hunspell dictionaries, unchanged, at `/dictionaries/<language>.{aff,dic}`;
each one's full licence is served beside it at `/dictionaries/<language>.license` (adr/0197).

- `en`, `en-GB`: [dictionary-en](https://github.com/wooorm/dictionaries) 4.0.0 and dictionary-en-gb
  3.0.0, from SCOWL and the wordlist.sourceforge.net project: MIT and BSD-style licences.
- `pt` (Brazilian Portuguese): dictionary-pt 4.0.0, from VERO (LibreOffice): used under MPL-2.0 (the
  package offers LGPL-3.0 or MPL-2.0).
- `hi` (Hindi): the hi_IN dictionary from [LibreOffice dictionaries](https://github.com/LibreOffice/dictionaries)
  (commit 79195b01), from the GNU Aspell Hindi word list by the janabhaaratii team: GPL-2.0-or-later.
  Kept in `apps/web/dictionaries` (word list gzipped in the repository, served unchanged; adr/0229).
- `ar` (Arabic): Ayaspell, from the same LibreOffice commit: used under the Mozilla Public License
  (the dictionary offers GPL-2.0+, LGPL-2.1+ or MPL-1.1+). Kept beside the Hindi files.

## Interface font (studio)

The studio serves the Latin and Latin Extended files of [Inter](https://github.com/rsms/inter), unchanged, from
`@fontsource-variable/inter` 5.3.2, under the SIL Open Font License 1.1: `packages/ui/src/fonts/Inter-OFL.txt`.
