import { t } from 'temenos';

export const AnalyticsQuery = t.Object({
  weeks: t.Optional(t.Numeric({ minimum: 1, maximum: 26, default: 8 })),
});

const Steps = t.Object({
  template: t.Integer(),
  published: t.Integer(),
  deployed: t.Integer(),
  key: t.Integer(),
  testPdf: t.Integer(),
  livePdf: t.Integer(),
  paid: t.Integer(),
});

/** Counts only: no workspace, person or content (adr/0214). */
export const AnalyticsReport = t.Object({
  generatedAt: t.String(),
  cohorts: t.Array(t.Object({ week: t.String(), workspaces: t.Integer(), steps: Steps })),
  medianHoursToFirstPdf: t.Union([t.Number(), t.Null()]),
  last30Days: t.Object({
    workspaces: t.Integer(),
    active: t.Integer(),
    adoption: t.Object({
      jobs: t.Integer(),
      schedules: t.Integer(),
      formLinks: t.Integer(),
      webhooks: t.Integer(),
      deliveryTargets: t.Integer(),
      comments: t.Integer(),
    }),
  }),
});
