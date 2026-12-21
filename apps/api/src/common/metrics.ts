// Pageloom's own figures on `/metrics`, next to temenos's request, database and job figures
// (build item 6.5, adr/0213). Labels are kinds and outcomes, never IDs: each label set is a series.
import { metrics } from 'temenos';

export const pagesMade = metrics.counter('pageloom_pages_total', {
  help: 'Pages of finished PDFs, by kind (generate, html, form, job, pdf-edit) and mode (test, live)',
  labels: ['kind', 'mode'],
});

export const refunds = metrics.counter('pageloom_refunds_total', {
  help: 'Held credits given back because a PDF was not finished, by kind',
  labels: ['kind'],
});

export const renderSeconds = metrics.histogram('pageloom_render_seconds', {
  help: 'Time to lay out and write one PDF, by kind',
  labels: ['kind'],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60],
});

export const refused = metrics.counter('pageloom_refused_total', {
  help: 'Requests refused before any charge, by error code (DATA_INVALID, RENDER_FAILED, ...)',
  labels: ['code'],
});

export const webhookDeliveries = metrics.counter('pageloom_webhook_deliveries_total', {
  help: 'Webhook delivery attempts, by outcome (delivered, retry, failed)',
  labels: ['outcome'],
});
