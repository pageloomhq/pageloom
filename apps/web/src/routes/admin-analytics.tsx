// Product analytics for staff (build item 6.5, adr/0214): weekly cohorts of new workspaces and the
// steps they reached, and which features were used in the last 30 days. Counts only.
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { t } from '../i18n';
import { api } from '../lib/api';
import { number } from '../lib/format';

const STEPS = ['template', 'published', 'deployed', 'key', 'testPdf', 'livePdf', 'paid'] as const;
type Step = (typeof STEPS)[number];
const FEATURES = [
  'jobs',
  'schedules',
  'formLinks',
  'webhooks',
  'deliveryTargets',
  'comments',
] as const;

interface Report {
  cohorts: { week: string; workspaces: number; steps: Record<Step, number> }[];
  medianHoursToFirstPdf: number | null;
  last30Days: {
    workspaces: number;
    active: number;
    adoption: Record<(typeof FEATURES)[number], number>;
  };
}

function stepName(step: Step): string {
  switch (step) {
    case 'template':
      return t('analytics.template', 'Template');
    case 'published':
      return t('analytics.published', 'Published');
    case 'deployed':
      return t('analytics.deployed', 'Deployed');
    case 'key':
      return t('analytics.key', 'API key');
    case 'testPdf':
      return t('analytics.testPdf', 'Test PDF');
    case 'livePdf':
      return t('analytics.livePdf', 'Live PDF');
    case 'paid':
      return t('analytics.paid', 'Paying');
  }
}

function featureName(feature: (typeof FEATURES)[number]): string {
  switch (feature) {
    case 'jobs':
      return t('analytics.jobs', 'Bulk jobs');
    case 'schedules':
      return t('analytics.schedules', 'Schedules');
    case 'formLinks':
      return t('analytics.formLinks', 'Form links');
    case 'webhooks':
      return t('analytics.webhooks', 'Webhooks');
    case 'deliveryTargets':
      return t('analytics.deliveryTargets', 'Delivery targets');
    case 'comments':
      return t('analytics.comments', 'Comments');
  }
}

const share = (part: number, whole: number) =>
  whole === 0 ? '–' : `${number(part)} (${Math.round((part / whole) * 100)}%)`;

export function ProductAnalytics() {
  const report = useQuery({
    queryKey: ['admin', 'analytics'],
    queryFn: () => api<Report>('/v1/admin/analytics', { query: { weeks: 8 } }),
  });
  const data = report.data;
  return (
    <section aria-labelledby="analytics" className="grid gap-3" data-testid="product-analytics">
      <h2 id="analytics" className="text-lg font-semibold">
        {t('analytics.title', 'Product')}
      </h2>
      {report.isError && (
        <p className="text-sm text-fg-muted">
          {t('analytics.failed', 'The figures could not be loaded.')}
        </p>
      )}
      {data && (
        <>
          <p className="text-sm text-fg-muted">
            {t(
              'analytics.summary',
              '{active} of {workspaces} workspaces made a PDF in the last 30 days. Median time to a first PDF: {hours}.',
              {
                active: number(data.last30Days.active),
                workspaces: number(data.last30Days.workspaces),
                hours:
                  data.medianHoursToFirstPdf === null
                    ? t('analytics.none', 'none yet')
                    : t('analytics.hours', '{hours} h', { hours: data.medianHoursToFirstPdf }),
              },
            )}
          </p>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('analytics.week', 'Week of')}</TableHead>
                  <TableHead>{t('analytics.newWorkspaces', 'New workspaces')}</TableHead>
                  {STEPS.map((s) => (
                    <TableHead key={s}>{stepName(s)}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.cohorts.map((c) => (
                  <TableRow key={c.week}>
                    <TableCell>{c.week}</TableCell>
                    <TableCell>{number(c.workspaces)}</TableCell>
                    {STEPS.map((s) => (
                      <TableCell key={s}>{share(c.steps[s], c.workspaces)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <h3 className="font-medium">
            {t('analytics.features', 'Workspaces using each feature, last 30 days')}
          </h3>
          <ul className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f}>
                {featureName(f)}: {number(data.last30Days.adoption[f])}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
