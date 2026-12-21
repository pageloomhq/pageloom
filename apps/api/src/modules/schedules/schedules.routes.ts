import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { ConnectorError } from '../connectors/connectors.schema';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { TemplateError } from '../templates/templates.schema';
import {
  NewSchedule,
  Schedule,
  ScheduleChanges,
  ScheduleError,
  ScheduleParams,
} from './schedules.schema';
import { scheduleCron, schedulesService } from './schedules.service';

const read = workspaceAccess();
// Schedules start jobs, which cost credits: the people and keys that may start a job.
const write = workspaceAccess({ content: ['write'] }, { key: 'generate' });
const params = t.Object({ workspaceId: t.String() });

export const schedulesRoutes = routes('/v1/workspaces/:workspaceId/schedules', {
  tag: 'Schedules',
  errors: {
    ...ScheduleError,
    ...TemplateError,
    ...GenerateError,
    ...CreditsError,
    ...ConnectorError,
  },
})
  .use(scheduleCron)
  .get('/', () => schedulesService.list(), {
    params,
    guard: read,
    response: t.Array(Schedule),
    detail: { description: "The workspace's schedules, with their next and last runs." },
  })
  .post('/', ({ body, user }) => schedulesService.create(user.id, body), {
    params,
    body: NewSchedule,
    guard: write,
    response: Schedule,
    bodyLimit: '50mb',
    detail: {
      description:
        'Makes a schedule: a bulk job from kept `records` or a data `url` (JSON, CSV or .xlsx, fetched at each run) on a cron expression in a time zone, at most once an hour. Each run is charged like a job; a run that cannot start records why and sends `schedule.failed`.',
    },
  })
  .get('/:scheduleId', ({ params }) => schedulesService.get(params.scheduleId), {
    params: ScheduleParams,
    guard: read,
    response: Schedule,
  })
  .patch('/:scheduleId', ({ params, body }) => schedulesService.update(params.scheduleId, body), {
    params: ScheduleParams,
    body: ScheduleChanges,
    guard: write,
    response: Schedule,
    bodyLimit: '50mb',
    detail: { description: 'Changes a schedule; `enabled: false` pauses it.' },
  })
  .delete('/:scheduleId', ({ params }) => schedulesService.remove(params.scheduleId), {
    params: ScheduleParams,
    guard: write,
  })
  .post(
    '/:scheduleId/run',
    ({ params }) => schedulesService.runNow(params.workspaceId, params.scheduleId),
    {
      params: ScheduleParams,
      guard: write,
      response: Schedule,
      detail: {
        description:
          'Runs the schedule now (its next run stays); the answer shows the job it started or why it could not.',
      },
    },
  );
