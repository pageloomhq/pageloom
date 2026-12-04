# Corpus

## Text

One line of text for each script, in `text/<ISO 15924 code>.txt` (`Zsym` is symbols, `Zsye` emoji, `Phnx`
stands for right-to-left scripts above U+FFFF).

`packages/engine/src/text/corpus.test.ts` sets every line with the fonts in `assets/fonts` and fails on a
character without a glyph. `expected-failures.json` names the samples that cannot be set yet, and why. The list
must match exactly, so it only changes on purpose: a sample leaves it when its font or feature arrives.

## Data

A folder for each case in `data/`: `template.json`, `data.json`, `expected.json` (the lines of text of each
page), `errors.json` (changes to the payload, with the error each must give) and, where styles depend on the
data, `styles.json` (the size and colour of named lines). `scripts/data-corpus.test.ts`
renders them. The names and amounts are made up, and the expected amounts were worked out by hand: change them
only when the template or payload changes, or the behaviour is meant to.
