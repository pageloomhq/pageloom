# 0024. Soft hyphens

Date: 2026-12-02. Status: accepted.

## Context

A soft hyphen (U+00AD) marks where a word may be divided. UAX #14 allows a break after it, which the
engine refused until it could draw a hyphen there. Automatic hyphenation will add the same breaks.

## Decision

- A line may end after a soft hyphen. It then shows U+2010, or `-` where the font has no U+2010, in
  the font, size, language and colour of the letter before. A font with neither gives no break.
- The hyphen's width counts in measuring, fitting and justifying. A break whose hyphen does not fit
  is passed over, so a longer line without a hyphen can still be used.
- Letter spacing goes before the hyphen and not after it.
- After a written hyphen or dash the line breaks without adding one. At the start of a word, as after
  any space, it does not add one.
- The hyphen's text in the display list is a soft hyphen, so the PDF writer states it with
  `ActualText` and copied words carry no visible hyphen. No contract changes.
- Right-to-left text does not break at soft hyphens yet.

## Consequences

- Text with soft hyphens can wrap differently from before.
- The narrowest width includes each divided part with its hyphen. Where the last part of a word is
  narrower than a hyphen, that is slightly wider than the word needs.
- Copy and search in PDF viewers are not checked.
