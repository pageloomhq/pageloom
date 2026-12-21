# Pageloom SDKs in other languages

Clients for the Pageloom API in Python, PHP, Java and .NET (build item 5.14, adr/0193). The
TypeScript SDK is `packages/sdk`. Every SDK:

- needs nothing beyond its language's standard library (PHP: the curl and json extensions);
- sends the API key as `Authorization: Bearer`, and an `Idempotency-Key` on every POST, so it retries
  POSTs, GETs and DELETEs on network failures, 429 and 502-504 (twice by default, honouring
  `Retry-After`) without running or charging twice; PUT and PATCH are never retried;
- raises one error type with the HTTP status, the stable `code`, `details`, `fields` and the
  `requestId` to quote to support;
- returns PDFs with the server's file name and the render warnings;
- checks webhook signatures (`pageloom-signature: t=<unix>,v1=<hex hmac-sha256 of "t.body">`) with a
  5-minute tolerance and several secrets while one is rotated.

| Language | Folder | Needs | Client |
|---|---|---|---|
| Python | `python/` | 3.9+ | `pageloom.Pageloom` |
| PHP | `php/` | 8.1+, ext-curl, ext-json | `Pageloom\Pageloom` |
| Java | `java/` | 17+ | `dev.pageloom.Pageloom` |
| .NET | `dotnet/` | .NET 8 | `Pageloom.PageloomClient` |

## The shared scenario

`apps/api/test/sdks.test.ts` starts the api, makes a test key and runs each language's
`conformance` program with these variables: `PAGELOOM_BASE_URL`, `PAGELOOM_API_KEY`,
`PAGELOOM_WORKSPACE_ID`, `PAGELOOM_TEMPLATE` (template JSON with a `number` field), and
`WEBHOOK_SECRET`, `WEBHOOK_BODY`, `WEBHOOK_HEADER`, `WEBHOOK_NOW` (a signed test event). The program
prints `ok <step>` for each of: create, publish, validate, generate, html, job, bundle, credits,
error (a 404 with its request ID), webhook (signed with the second of two secrets) and
webhook-tampered (a changed body is refused). A language whose tools are missing is skipped.

Nothing here is published yet: package names (`pageloom` on PyPI, `pageloom/pageloom` on Packagist,
the Maven group, `Pageloom` on NuGet) are chosen at publish time, with the owner's approval.
