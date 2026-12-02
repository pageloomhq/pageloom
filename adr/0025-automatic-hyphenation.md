# 0025. Automatic hyphenation

Date: 2026-12-02. Status: accepted.

## Context

Narrow and justified columns need words divided where the template did not mark them. Model v2 had
no setting for it.

## Decision

- Paragraph settings gain `hyphenate`, off by default, so existing templates keep their lines.
- Break points come from `hyphen` 1.14.1 with patterns for `en-US`, `en-GB`, `de` (reformed), `fr`
  and `es`. The language is the `lang` of the text where a word starts. Other English regions use
  `en-US`. Without one of these languages only soft hyphens divide words.
- Words of 5 to 64 letters are divided, keeping 2 letters before the hyphen and after it 3 in
  English, 2 otherwise.
- A word with a soft hyphen is divided only there. A token with digits, symbols, a written hyphen or
  combining marks is not divided.
- Where runs differ, a word takes the `hyphenate` and `lang` of the run it starts in. Inline marks
  have no `hyphenate`, so a template sets it by paragraph.
- Any space parts words. A divided line is set as for a soft hyphen (adr/0024).
- `hyphen` keeps every word it is given, and writes them to a table in some pattern sets. Each
  paragraph builds its own hyphenator with a copy of that table, so nothing is kept between renders.
- The patterns are imported statically, so the engine stays portable.

## Consequences

- A new `hyphen` version can move line breaks, so an upgrade is an engine change.
- All five pattern sets are in every engine bundle.
- Text written with decomposed accents is not hyphenated.
- Right-to-left paragraphs are not hyphenated.
- Pattern notices must ship with the product: `en-US` (Gerard D.C. Kuiken) allows use if its notice
  is kept; `en-GB`, `de`, `fr` and `es` are MIT; `hyphen` is ISC. This was read from the upstream
  TeX files, not from the published package, which carries no notice per file.
