import { errors, t } from 'temenos';
import { ConnectorRead } from '../connectors/connectors.schema';
import { PdfPost } from '../generate/generate.schema';
import { Environment } from '../templates/templates.schema';

/** Records one job may have. */
export const MOST_RECORDS = 10_000;

const Output = t.Union([t.Literal('zip'), t.Literal('merged')], {
  description:
    '`zip`: one PDF per record; `merged`: every record in one PDF (at most 100 records until 2.7)',
});

export const NewJob = t.Object({
  templateId: t.String(),
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  output: Output,
  /** The data of each document, in order. Give this or `connector`. */
  records: t.Optional(t.Array(t.Unknown(), { minItems: 1, maxItems: MOST_RECORDS })),
  /**
   * A data connector read now for the records instead (adr/0223), with how its columns map to
   * the data as for a spreadsheet.
   */
  connector: t.Optional(ConnectorRead),
  /** A record field that names each PDF of a zip, such as `number`. */
  nameField: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
  /** The name the finished file is offered under. */
  fileName: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  /**
   * Post-processing of each record's PDF (adr/0148). With `merged`, only `watermark`. Kept
   * encrypted with the records until the job has run.
   */
  pdf: t.Optional(PdfPost),
  /** Delivery targets the finished file is sent to (adr/0169), at most 5. */
  deliverTo: t.Optional(t.Array(t.String(), { maxItems: 5, uniqueItems: true })),
});

export const JobStatus = t.Union([
  t.Literal('queued'),
  t.Literal('running'),
  t.Literal('succeeded'),
  t.Literal('failed'),
]);

export const Job = t.Object({
  id: t.String(),
  templateId: t.String(),
  version: t.Integer(),
  output: Output,
  status: JobStatus,
  records: t.Integer(),
  done: t.Integer(),
  fileName: t.String(),
  pages: t.Union([t.Integer(), t.Null()]),
  size: t.Union([t.Integer(), t.Null()]),
  error: t.Union([t.Record(t.String(), t.Unknown()), t.Null()]),
  /** Started with a test key: free, every page marked TEST. */
  test: t.Boolean(),
  /** Delivery targets the file is sent to when it succeeds; see `.../deliveries`. */
  deliverTo: t.Array(t.String()),
  createdAt: t.Date(),
  finishedAt: t.Union([t.Date(), t.Null()]),
  expiresAt: t.Union([t.Date(), t.Null()]),
  /** A link to the finished file, valid for 15 minutes; only when it succeeded and has not expired. */
  url: t.Optional(t.String()),
});

export const JobParams = t.Object({ workspaceId: t.String(), jobId: t.String() });

export const JobError = errors({
  RECORDS_REQUIRED: [400, 'Give either records or connector.'],
  NO_RECORDS: [422, 'The connector gave no records.'],
  MERGED_TOO_MANY: [422, 'A merged file can have at most 100 records for now; use a zip.'],
});
