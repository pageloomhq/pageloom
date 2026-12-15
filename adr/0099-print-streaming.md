# 0099. Streaming prints

- Status: accepted
- Date: 2026-12-15

## Context

PR.6b: the spec asks for streaming output with flat memory (`printHtmlStream`). The engine already writes
the PDF to a sink page by page, but print collected every chunk, and checked `limits.maxPages` only after the
whole file was written.

## Decision

- The engine's `PdfOptions.beforeWrite(document)` runs once layout is done, before the first byte; throwing
  stops the write. Print checks the page limit there, so a refused document sends nothing.
- `Printer.printTo(options, sink)` writes to any sink (a returned promise holds the print back) and returns
  the summary (pages, warnings, timings). `print` is `printTo` into memory plus the hash; `printStream`
  wraps it in a web `ReadableStream` (16 chunks buffered, then the print waits for the reader). A reader that
  cancels stops the print with `print.cancelled`.
- `@pageloom/print/server` adds `printHtmlTo` and `printHtmlStream` over the shared printer.

## Consequences

- Layout still holds the whole document (display lists) before writing; only the PDF bytes are flat. A
  streamed print has no hash.
- Warnings are known only at the end, in the summary.
