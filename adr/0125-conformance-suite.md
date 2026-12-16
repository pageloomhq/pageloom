# 0125. The conformance suite

- Status: accepted
- Date: 2026-12-16

## Context

PR.12e (1.0). The spec asks for a public conformance suite: corpora for Puppeteer templates, Paged.js documents,
MathML and LaTeX, images and fonts, with results for each release.

## Decision

- **Runner:** `bun run conformance` (`scripts/conformance.ts`) prints every corpus document with `printHtml`
  and the bundled fonts: the HTML corpus with its images, the print corpus (Paged.js print CSS, math, emoji),
  one page of every script in the text corpus that a font covers, and Puppeteer `page.pdf()` options mapped
  by `fromPuppeteerOptions` (`tests/corpus/conformance/puppeteer.json`).
- **Per document:** pages, every warning (mapping warnings first), whether two runs give the same bytes, and
  whether the document printed as PDF/A-2b passes veraPDF (`VERAPDF` names the command).
- **Published:** the results go to `docs/conformance/results.json` and `results.md` in the repository.
  Recording needs veraPDF, so that PDF/A results are never guessed. `bun run check:conformance` reruns and
  fails if anything but the PDF/A column changed (that column is compared only where veraPDF runs). A
  scripts test checks that the case list matches the results and that one case prints as recorded.
- **Not a gate on warnings:** warnings are listed, not failed on. A new warning still changes the results, so
  it is reviewed in the diff.

## Consequences

- Behaviour changes that touch a corpus document need `bun run conformance` with veraPDF, and the diff of
  `results.md` shows the effect.
- Hosting the results on the docs site is part of the launch checklist, which waits for the user.
