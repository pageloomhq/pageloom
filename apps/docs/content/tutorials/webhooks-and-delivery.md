# Tutorial: webhooks and delivery

Jobs run in the background. Instead of polling, let Pageloom tell your server when one finishes, and
send the file where it needs to go.

## Webhooks

### 1. Add an endpoint

```ts
const endpoint = await pageloom.webhooks.create({
  url: 'https://example.com/hooks/pageloom',
  events: ['job.succeeded', 'job.failed'],
});
// endpoint.secret (whsec_...) is shown only now and when you rotate it: store it.
```

Events include `job.succeeded`, `job.failed`, `template.published`, `template.deployed`,
`delivery.sent`, `delivery.failed` and `schedule.failed`. `audit.recorded` streams every audit
event and is sent only to endpoints that ask for it by name.

### 2. Check each delivery

Verify the signature against the raw body before you trust it:

```ts
import { verifyWebhook } from '@pageloom/sdk';

export async function POST(request: Request) {
  const raw = await request.text();
  const event = await verifyWebhook(raw, request.headers.get('pageloom-signature'), secret);
  if (event.type === 'job.succeeded') {
    // event.data.jobId: download the file with pageloom.jobs.download
  }
  return new Response(null, { status: 204 });
}
```

Answer with any 2xx quickly and do the work afterwards. Failed deliveries are retried for three
days; `pageloom.webhooks.deliveries(id)` lists them and `replay` sends one again.

## Delivery targets

A delivery target receives a job's file when the job succeeds: an email list (a download link is
sent to each address) or an S3-compatible bucket.

```bash
curl -X POST "$PAGELOOM_BASE_URL/v1/workspaces/$WORKSPACE/delivery-targets" \
  -H "Authorization: Bearer $PAGELOOM_API_KEY" -H "Content-Type: application/json" \
  -d '{
    "name": "Accounts team",
    "settings": { "kind": "email", "to": ["accounts@example.com"], "subject": "Statements are ready" }
  }'
```

For a bucket, use `"kind": "s3"` with `endpoint`, `region`, `bucket`, an optional `prefix` and an
access key. The secret is stored encrypted and never shown again. `POST .../delivery-targets/{id}/test`
sends a test mail or writes `pageloom-test.txt` so you can check the settings.

Then name targets in `deliverTo` on a job or a schedule:

```json
{ "templateId": "...", "environment": "production", "output": "zip", "records": [],
  "deliverTo": ["<target id>"] }
```

`GET .../jobs/{id}/deliveries` shows where the file went and how each delivery went. Every mail has a
one-click unsubscribe link, and addresses that unsubscribe are not mailed again.
