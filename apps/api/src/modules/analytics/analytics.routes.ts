import { routes } from 'temenos';
import { AnalyticsQuery, AnalyticsReport } from './analytics.schema';
import { analyticsService } from './analytics.service';

// Product analytics for platform staff (build item 6.5, adr/0214), hidden from the reference like
// the rest of the admin API.
export const analyticsRoutes = routes('/v1/admin/analytics', { tag: 'Admin' }).get(
  '/',
  ({ query }) => analyticsService.report(query.weeks ?? 8),
  {
    role: 'admin',
    query: AnalyticsQuery,
    response: AnalyticsReport,
    detail: {
      hide: true,
      description:
        'Weekly cohorts of new workspaces and the steps they reached, and feature use in the last 30 days. Counts only.',
    },
  },
);
