# Text corpus

One line of text for each script, in `text/<ISO 15924 code>.txt` (`Zsym` is symbols, `Zsye` emoji, `Phnx`
stands for right-to-left scripts above U+FFFF).

`packages/engine/src/text/corpus.test.ts` sets every line with the fonts in `assets/fonts` and fails on a
character without a glyph. `expected-failures.json` names the samples that cannot be set yet, and why. The list
must match exactly, so it only changes on purpose: a sample leaves it when its font or feature arrives.
