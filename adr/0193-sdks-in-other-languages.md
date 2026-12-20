# 0193. SDKs in Python, PHP, Java and .NET

- Status: accepted
- Date: 2026-12-20

## Context

5.14 asks for SDKs beyond TypeScript (adr/0149). The OpenAPI document is about 1 MB with every
error repeated per operation, and generated clients would bring each language's HTTP and JSON
libraries, which need approval, and would not share the retry and idempotency rules of the
TypeScript SDK.

## Decision

- Hand-written, dependency-free clients in `sdks/<language>/`: Python 3.9+ (urllib), PHP 8.1+
  (curl and json extensions), Java 17+ (`java.net.http`, with a small JSON reader and writer of our
  own), .NET 8 (`HttpClient`, `System.Text.Json.Nodes`).
- Same behaviour as `@pageloom/sdk`: bearer key, an `Idempotency-Key` on every POST, retries of POST,
  GET and DELETE on network failures, 429 and 502-504 (and `IDEMPOTENCY_IN_PROGRESS`) with
  `Retry-After`, never PUT or PATCH; one error type with status, code, details, fields and request
  ID; PDFs with file name and warnings; webhook signature checks with tolerance and rotation.
- Calls covered: templates (list, get, create, draft, publish, deploy, validate, generate, import,
  export and import of bundles), HTML render, jobs (create, get, wait, download), assets (upload,
  list, delete), credits. Bodies and answers are each language's plain JSON values (dicts, arrays,
  maps, JSON nodes), not generated types, so new optional API fields need no SDK release.
- One shared scenario, run by `apps/api/test/sdks.test.ts` against the real api for each language
  whose tools are installed (GitHub's Ubuntu runners have all four).
- Licence Apache-2.0, like the TypeScript SDK. Nothing is published: names on PyPI, Packagist, Maven
  Central and NuGet are chosen at publish time with the owner.

## Consequences

- Four more clients to keep in step with the API; the scenario test fails when a shape they use
  changes. Less-used calls (webhook endpoints, fonts, regression, starters) are reached through each
  client's generic `call`/`send`.
- The Java Maven group (`dev.pageloom`) is a placeholder until a domain or `io.github.pageloomhq`
  is chosen for publishing.
