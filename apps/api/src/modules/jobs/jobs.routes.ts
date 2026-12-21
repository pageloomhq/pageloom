import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { ConnectorError } from '../connectors/connectors.schema';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { TemplateError } from '../templates/templates.schema';
import { Job, JobError, JobParams, NewJob } from './jobs.schema';
import { failStuckJobsCron, jobsService, renderJob } from './jobs.service';

const read = workspaceAccess();
// Jobs cost credits, so starting one takes an editor.
const start = workspaceAccess({ content: ['write'] }, { key: 'generate' });

export const jobsRoutes = routes('/v1/workspaces/:workspaceId/jobs', {
  tag: 'Jobs',
  errors: { ...TemplateError, ...GenerateError, ...JobError, ...CreditsError, ...ConnectorError },
})
  .use(renderJob)
  .use(failStuckJobsCron)
  .post('/', ({ params, body, user }) => jobsService.create(params.workspaceId, user.id, body), {
    params: t.Object({ workspaceId: t.String() }),
    body: NewJob,
    guard: start,
    response: Job,
    bodyLimit: '50mb',
    detail: {
      description:
        'Starts a bulk job: one PDF per record in a zip, or one merged PDF. Poll the job for its status and link.',
    },
  })
  .get('/', () => jobsService.list(), {
    params: t.Object({ workspaceId: t.String() }),
    guard: read,
    response: t.Array(Job),
  })
  .get('/:jobId', ({ params }) => jobsService.get(params.jobId), {
    params: JobParams,
    guard: read,
    response: Job,
  });
