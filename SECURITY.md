# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's
[private vulnerability reporting](https://github.com/pageloomhq/pageloom/security/advisories/new) for this
repository. Do not open a public issue. Include the package and version, a minimal input that shows the
problem, and what you expected.

We aim to acknowledge a report within 3 working days and to agree a disclosure date with you. Fixes are
released for the latest minor version of each supported major version.

## Supported versions

| Package | Supported |
|---|---|
| `@pageloom/print` 1.x | yes |
| earlier pre-releases | no |

## What the print packages promise

`@pageloom/print` is built to print untrusted HTML. Reports that break any of these are in scope:

- No JavaScript runs: scripts, event handlers, iframes, objects and SVG are dropped.
- No file or network access of its own: remote pictures are loaded only through a `fetch` you pass in,
  and `file:` and other schemes are refused.
- Template data is escaped, and expressions use a safe evaluator with step and depth limits, never `eval`.
- Hostile input (deep nesting, huge documents, hostile PDFs to merge, decompression bombs) fails with a
  stable error code within the configured limits, not a crash or unbounded memory use.
- The HTTP server (`pageloom-print serve`) needs a bearer token and binds to 127.0.0.1 by default.

Out of scope: a `fetch` function you supply that reaches internal hosts (your fetch decides what it can
reach), and output from `{{{triple}}}` template fields, which insert HTML on purpose.
