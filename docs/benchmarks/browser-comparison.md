# Pageloom and a browser, printing the same documents

Made by `bun run compare:browser` (scripts/compare-browser.ts). The documents are the HTML conformance
corpus (`tests/corpus/html`), printed by `@pageloom/print` and by headless Chromium through Playwright
(`page.setContent`, then `page.pdf` with `preferCSSPageSize` and `printBackground`, as a Puppeteer
service does). Pictures are the same bytes: Pageloom gets them as resources, Chromium as data URLs.

## Summary

- **Warm:** Chromium is faster: 253 ms against 811 ms for all 9 documents.
  Most of Pageloom's time is font subsetting and compression in JavaScript and WebAssembly.
- **Cold:** Pageloom is faster: 4432 ms against 6091 ms, as no browser starts.
- **Memory:** Pageloom peaks at 256 MB; Chromium at 928 MB.
- **Same document, same bytes:** Pageloom output is deterministic; Chromium output carries dates.

## Method

- Machine: Intel(R) Xeon(R) Processor @ 2.10GHz × 4, 16 GB; Bun 1.4.4; Chromium 158.0.8127.88.
- **Warm:** the median of 7 prints after one unmeasured print, in a process that has
  already started (Pageloom with its fonts loaded, Chromium with its browser and page open).
- **Cold:** one print in a new process: start, set-up, print, exit.
- **Memory:** the peak resident memory of the measuring process and all its children (Chromium runs
  several), sampled every 20 ms.
- Both write to memory, not disk. Pageloom output is compressed and tagged (its defaults); Chromium
  output is untagged.
- Neither side is tuned. Results on another machine will differ; the script is in the repository so they
  can be checked.

## What this does not measure

- Fidelity. Chromium runs the whole web platform; Pageloom supports the subset its conformance results
  list (docs/conformance/results.md) and reports what it leaves out. The page counts below show where
  layout differs.
- JavaScript in the page: Pageloom runs none.
- Throughput under load with a pool of browsers or workers.

## Results

| Document | Pages (P / C) | Warm P | Warm C | Cold P | Cold C | Memory P | Memory C | Size P | Size C |
|---|---|---|---|---|---|---|---|---|---|
| certificate.html | 1 / 1 | 73 ms | 23 ms | 430 ms | 646 ms | 169 MB | 876 MB | 20 KB | 21 KB |
| handbook.html | 2 / 2 | 87 ms | 32 ms | 484 ms | 752 ms | 184 MB | 905 MB | 28 KB | 26 KB |
| invoice.html | 1 / 1 | 89 ms | 30 ms | 516 ms | 688 ms | 185 MB | 914 MB | 38 KB | 37 KB |
| letter.html | 1 / 1 | 70 ms | 23 ms | 454 ms | 717 ms | 162 MB | 894 MB | 21 KB | 23 KB |
| notice.html | 1 / 1 | 80 ms | 28 ms | 444 ms | 676 ms | 176 MB | 912 MB | 30 KB | 31 KB |
| plans.html | 1 / 1 | 68 ms | 24 ms | 443 ms | 636 ms | 163 MB | 904 MB | 23 KB | 28 KB |
| report.html | 2 / 2 | 94 ms | 34 ms | 559 ms | 661 ms | 195 MB | 923 MB | 40 KB | 46 KB |
| statement.html | 3 / 4 | 189 ms | 37 ms | 699 ms | 662 ms | 256 MB | 928 MB | 99 KB | 29 KB |
| ticket.html | 1 / 1 | 61 ms | 21 ms | 403 ms | 653 ms | 163 MB | 891 MB | 21 KB | 24 KB |
| **All 9** | | 811 ms | 253 ms | 4432 ms | 6091 ms | | | | |

P is Pageloom and C is Chromium.
