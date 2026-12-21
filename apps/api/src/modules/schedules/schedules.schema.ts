import { errors, t } from 'temenos';
import { MOST_RECORDS } from '../jobs/jobs.schema';
import { Environment } from '../templates/templates.schema';

const Output = t.Union([t.Literal('zip'), t.Literal('merged')]);
const Mapping = t.Array(t.Union([t.String({ maxLength: 300 }), t.Null()]), { maxItems: 1000 });

const fields = {
  name: t.String({ minLength: 1, maxLength: 200 }),
  /** Which deployment each run generates from. */
  environment: Environment,
  /** Five fields (minute hour day-of-month month day-of-week), at most once an hour: `0 8 * * 1-5`. */
  cron: t.String({ minLength: 9, maxLength: 100 }),
  /** IANA time zone, such as `Europe/Berlin`. */
  timeZone: t.String({ minLength: 1, maxLength: 64 }),
  output: Output,
  /** A record field that names each PDF of a zip. */
  nameField: t.Union([t.String({ minLength: 1, maxLength: 100 }), t.Null()]),
  /** The finished file's name; the schedule's name and the run date when left out. */
  fileName: t.Union([t.String({ minLength: 1, maxLength: 200 }), t.Null()]),
  enabled: t.Boolean(),
  /** Delivery targets each run's file is sent to (adr/0169). */
  deliverTo: t.Array(t.String(), { maxItems: 5, uniqueItems: true }),
};

export const NewSchedule = t.Object({
  name: fields.name,
  templateId: t.String(),
  environment: t.Optional(fields.environment),
  cron: fields.cron,
  timeZone: t.Optional(fields.timeZone),
  /** The data of each run's documents, kept encrypted. Give this, `url` or `connectorId`. */
  records: t.Optional(t.Array(t.Unknown(), { minItems: 1, maxItems: MOST_RECORDS })),
  /** An https link fetched at each run: JSON records (a list, or `{ records }`), CSV or .xlsx. */
  url: t.Optional(t.String({ minLength: 8, maxLength: 2000 })),
  /** A data connector read at each run (adr/0223), instead of `records` or `url`. */
  connectorId: t.Optional(t.String()),
  /** For a spreadsheet link or connector (adr/0168). */
  sheet: t.Optional(t.String({ maxLength: 200 })),
  mapping: t.Optional(Mapping),
  groupBy: t.Optional(t.Integer({ minimum: 0, maximum: 999 })),
  output: fields.output,
  nameField: t.Optional(fields.nameField),
  fileName: t.Optional(fields.fileName),
  enabled: t.Optional(fields.enabled),
  deliverTo: t.Optional(fields.deliverTo),
});

/** Changes; the data source changes only by giving `records`, `url` or `connectorId`. */
export const ScheduleChanges = t.Partial(
  t.Object({
    ...fields,
    records: t.Array(t.Unknown(), { minItems: 1, maxItems: MOST_RECORDS }),
    url: t.String({ minLength: 8, maxLength: 2000 }),
    connectorId: t.String(),
    sheet: t.Union([t.String({ maxLength: 200 }), t.Null()]),
    mapping: t.Union([Mapping, t.Null()]),
    groupBy: t.Union([t.Integer({ minimum: 0, maximum: 999 }), t.Null()]),
  }),
);

export const Schedule = t.Object({
  id: t.String(),
  name: t.String(),
  templateId: t.String(),
  environment: t.String(),
  cron: t.String(),
  timeZone: t.String(),
  source: t.Union([t.Literal('records'), t.Literal('url'), t.Literal('connector')]),
  url: t.Union([t.String(), t.Null()]),
  connectorId: t.Union([t.String(), t.Null()]),
  /** How many records are kept (source `records`); the records themselves are never shown again. */
  records: t.Union([t.Integer(), t.Null()]),
  sheet: t.Union([t.String(), t.Null()]),
  mapping: t.Union([Mapping, t.Null()]),
  groupBy: t.Union([t.Integer(), t.Null()]),
  output: t.String(),
  nameField: t.Union([t.String(), t.Null()]),
  fileName: t.Union([t.String(), t.Null()]),
  enabled: t.Boolean(),
  deliverTo: t.Array(t.String()),
  nextRunAt: t.Union([t.Date(), t.Null()]),
  lastRunAt: t.Union([t.Date(), t.Null()]),
  lastJobId: t.Union([t.String(), t.Null()]),
  lastError: t.Union([t.Object({ code: t.String(), message: t.String() }), t.Null()]),
  createdAt: t.Date(),
});

export const ScheduleParams = t.Object({ workspaceId: t.String(), scheduleId: t.String() });

export const ScheduleError = errors({
  SCHEDULE_INVALID: [400, 'The schedule is not valid.'],
  SCHEDULE_NOT_FOUND: [404, 'Schedule not found.'],
});
