# Testing and quality

| Level | Proves | Tools |
|---|---|---|
| Unit | Model, expressions, validation, layout, writer | bun test |
| Property | Fitted text never overflows, pagination never loses rows, LaTeX and templates round-trip, PDFs re-parse | fast-check |
| Golden | Templates, HTML, formulas, images identical to approved snapshots in every script | mupdf, pixelmatch |
| Canvas equals PDF | Preview matches output | Playwright |
| HTML reference | Native renderer close to a browser (Chromium in CI only) | Playwright |
| Determinism | Two renders and two runtimes give identical bytes | bun test |
| Standards | PDF/A and PDF/UA valid | veraPDF |
| Component | UI behaviour, looks, accessibility | Storybook, Vitest browser, axe |
| API integration | Auth, isolation, billing exactly once, idempotency, audit, webhooks | bun test, Testcontainers |
| Security | SSRF, hostile HTML and uploads, patterns, isolation | suites, pen test |
| End to end | Sign-up to PDF | Playwright |
| Performance | Engine and browser budgets | CI benchmarks |

Global readiness: every feature tested in at least three scripts and two locales; corpora include CJK, Hebrew and emoji. Practices: Conventional Commits, small pull requests, decision records, definition of done in `build-plan.md`.
