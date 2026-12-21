# Pageloom API: getting started

Pageloom turns a template and your data (JSON) into a PDF. This guide goes from an API key to your
first PDF, then covers bulk jobs, HTML, webhooks and errors. The full reference is
[`openapi.json`](openapi.json), also served by the API at `/docs` (page) and `/docs/json`.

## 1. A key and a workspace

Every request carries an API key: `Authorization: Bearer sk_...`.

- `sk_test_...` keys are free. Every page they make is marked TEST. Use them while you build.
- `sk_live_...` keys use credits (one per page). The workspace needs a paid plan for them.

Make a key in the dashboard. Until the dashboard ships, a signed-in member can make one with
`POST /v1/workspaces/{workspaceId}/api-keys` and `{ "name": "Server", "mode": "test" }`. The answer
shows the key once: store it as a secret. A key acts for the member who made it, within its
`scopes`. Scopes are `read`, `generate`, `templates`, `release`, `webhooks` and `audit`.

Every path is under `/v1/workspaces/{workspaceId}`, the workspace the key belongs to.

## 2. Install the SDK

```bash
npm install @pageloom/sdk     # or: bun add @pageloom/sdk
```

```ts
import { Pageloom } from '@pageloom/sdk';

const pageloom = new Pageloom({
  apiKey: process.env.PAGELOOM_API_KEY!,
  workspaceId: process.env.PAGELOOM_WORKSPACE_ID!,
  baseUrl: process.env.PAGELOOM_BASE_URL!, // such as https://api.example.com
});
```

The SDK has no dependencies and runs in Node 20+, Bun, Deno, edge workers and browsers. Keep live
keys on servers.

## 3. Your first PDF

```ts
import { writeFile } from 'node:fs/promises';

// A template: model v2 JSON from the studio, or an HTML template.
const template = await pageloom.templates.create({
  name: 'Invoice',
  template: {
    kind: 'html',
    html: '<h1>Invoice {{number}}</h1><p>Total: {{total}}</p>',
    css: 'h1 { color: #1d4ed8 }',
  },
});
await pageloom.templates.publish(template.id);                  // version 1, immutable
await pageloom.templates.deploy(template.id, 'production', 1);

const pdf = await pageloom.templates.generate(template.id, {
  environment: 'production',
  data: { number: 'A-001', total: '€ 120.00' },
  fileName: 'invoice-A-001.pdf',
});
await writeFile(pdf.fileName ?? 'invoice.pdf', pdf.bytes);
```

Pin a version with `environment` (`staging` or `production`) or `version: 3`. Your code keeps
working while the template changes: publish, test on staging, then deploy to production, or roll back
with `pageloom.templates.rollback(id, 'production')`.

Check data for free, without making a PDF:

```ts
const check = await pageloom.templates.validate(template.id, {
  environment: 'production',
  data,
  layout: true, // also paginate: check.pages
});
if (!check.ok) console.log(check.errors); // [{ code, path, message, stage }]
```

## 4. HTML without a template

```ts
const pdf = await pageloom.html.render({
  document: { html: '<h1>{{title}}</h1>', css: 'h1 { font-size: 28pt }', page: { size: 'A4' } },
  data: { title: 'Hello' },
});
console.log(pdf.warnings); // HTML and CSS features the native renderer skipped
```

## 5. Many documents: jobs

```ts
const job = await pageloom.jobs.create({
  templateId: template.id,
  environment: 'production',
  output: 'zip',          // one PDF per record; 'merged' for one PDF
  records: customers,     // up to 10,000
  nameField: 'number',    // names each PDF in the zip
});
const done = await pageloom.jobs.wait(job.id);
if (done.status === 'succeeded') await writeFile('invoices.zip', await pageloom.jobs.download(done));
```

Or skip the polling and get a `job.succeeded` webhook (section 7).

## 6. Finishing the PDF

`generate`, `html.render` and `jobs.create` take `pdf` options:

```ts
pdf: {
  password: { owner: 'owner-secret', user: 'open-me', permissions: ['print'] },
  prepend: [coverAssetId], // PDF assets uploaded with pageloom.assets.upload(bytes)
  append: [termsAssetId],
  watermark: { text: 'COPY', opacity: 0.15, pages: 'all' },
}
```

Images and PDFs go in with `pageloom.assets.upload(bytes, { name })`. Fonts (TTF, OTF, WOFF and WOFF2) go in with
`pageloom.fonts.upload(bytes)`. Existing pdfme templates, HTML pages and fillable PDF forms become
templates with `pageloom.templates.import({ name, format, source | assetId })`.

## 7. Webhooks

```ts
const endpoint = await pageloom.webhooks.create({
  url: 'https://example.com/hooks/pageloom',
  events: ['job.succeeded', 'job.failed'],
});
// Store endpoint.secret (whsec_...): it is shown only now and on rotation.
```

Check each delivery against the raw body before trusting it:

```ts
import { verifyWebhook } from '@pageloom/sdk';

const event = await verifyWebhook(rawBody, request.headers.get('pageloom-signature'), secret);
if (event.type === 'job.succeeded') { /* event.data.jobId */ }
```

Deliveries are retried for 3 days. `pageloom.webhooks.deliveries(id)` lists them and `replay`
sends one again.

## 8. Errors, retries and idempotency

Every error has one shape: `{ statusCode, error, message, code, requestId, details?, fields? }`.
The SDK throws it as `PageloomError`:

```ts
import { PageloomError } from '@pageloom/sdk';

try {
  await pageloom.templates.generate(id, { environment: 'production', data });
} catch (e) {
  if (e instanceof PageloomError && e.code === 'DATA_INVALID') console.log(e.details.errors);
  else throw e;
}
```

| Code | Status | Meaning |
|---|---|---|
| `DATA_INVALID` | 422 | The data does not match the template; `details.errors` lists every problem (not billed) |
| `RENDER_FAILED` | 422 | The data fits but cannot be laid out, such as too many pages (not billed) |
| `CREDITS_EXHAUSTED` | 402 | Add credits |
| `NOT_DEPLOYED` | 404 | Nothing is deployed to that environment |
| `MISSING_SCOPE` | 403 | The key lacks a scope; `details.scope` names it |
| `IDEMPOTENCY_KEY_REUSED` | 422 | This `Idempotency-Key` was used for a different request; use a new key |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | The same key is still running; retry shortly (the SDK does) |
| `RATE_LIMITED` | 429 | Slow down; `Retry-After` says when |

Codes never change; messages may. Quote `requestId` when you contact support.

Every POST takes an `Idempotency-Key` header. The same key never runs or charges twice. The SDK
sends a random key for each call, so its own retries are safe. It retries network failures, 429 and
502-504 twice by default (`maxRetries`). Pass your own key (`{ idempotencyKey }`) to make a retry
safe across restarts of your process.

Long lists (templates, a template's versions) answer at most 200 items (`?limit=` for fewer). When
there are more, the answer has an `X-Next-Cursor` header: send it back as `?cursor=` for the next
page. No header means the last page. The TypeScript SDK reads every page for you.

## 9. The CLI and local preview

The SDK ships a `pageloom` command. It reads `PAGELOOM_API_KEY`, `PAGELOOM_WORKSPACE_ID` and
`PAGELOOM_BASE_URL`.

```bash
npx pageloom generate <templateId> --data data.json --env production --out invoice.pdf
npx pageloom validate <templateId> --data data.json --layout      # exit 1 when invalid
npx pageloom render page.html --css page.css --data data.json     # HTML to PDF
npx pageloom preview page.html --css page.css --data data.json    # re-renders on every save
npx pageloom jobs create <templateId> --records rows.json --wait  # writes the zip
npx pageloom import form.pdf --format pdf-form --name "Tax form"
```

With a test key `preview` is free: keep the PDF open in a viewer that reloads on change.

## 10. Other languages

Generate a client from [`openapi.json`](openapi.json), or call the API directly:

```bash
curl -X POST "$PAGELOOM_BASE_URL/v1/workspaces/$WORKSPACE/templates/$TEMPLATE/generate" \
  -H "Authorization: Bearer $PAGELOOM_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"environment":"production","data":{"number":"A-001"}}' \
  -o invoice.pdf
```
