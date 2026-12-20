import { routes, t } from 'temenos';
import { readDownloadToken, readUnsubscribeToken } from '../../common/delivery/links';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  Delivery,
  DeliveryError,
  NewTarget,
  Target,
  TargetChanges,
  TargetParams,
  TestResult,
} from './deliveries.schema';
import { deliveriesService, deliverJob } from './deliveries.service';

const read = workspaceAccess();
// Targets hold addresses and store keys: owners and admins, in the studio (no API keys).
const manage = workspaceAccess({ workspace: ['update'] });
const params = t.Object({ workspaceId: t.String() });

export const deliveriesRoutes = routes('/v1/workspaces/:workspaceId/delivery-targets', {
  tag: 'Delivery',
  errors: DeliveryError,
})
  .use(deliverJob)
  .get('/', () => deliveriesService.list(), {
    params,
    guard: read,
    response: t.Array(Target),
    detail: { description: "The workspace's delivery targets: email lists and S3 buckets." },
  })
  .post('/', ({ body, user }) => deliveriesService.create(user.id, body), {
    params,
    body: NewTarget,
    guard: manage,
    response: Target,
    detail: {
      description:
        'Makes a delivery target. Jobs and schedules name targets in `deliverTo`; when a job succeeds its file is sent to each. Email sends a download link (valid while the file is kept) to each address; S3 puts the file under the prefix.',
    },
  })
  .get('/:targetId', ({ params }) => deliveriesService.get(params.targetId), {
    params: TargetParams,
    guard: read,
    response: Target,
  })
  .patch('/:targetId', ({ params, body }) => deliveriesService.update(params.targetId, body), {
    params: TargetParams,
    body: TargetChanges,
    guard: manage,
    response: Target,
  })
  .delete('/:targetId', ({ params }) => deliveriesService.remove(params.targetId), {
    params: TargetParams,
    guard: manage,
  })
  .post(
    '/:targetId/test',
    async ({ params, set }) => {
      const result = await deliveriesService.test(params.workspaceId, params.targetId);
      set.status = 200;
      return result;
    },
    {
      params: TargetParams,
      guard: manage,
      response: TestResult,
      idempotent: false,
      rateLimit: { max: 10, per: '10m' },
      detail: {
        description:
          'Sends a test: a short mail to each address, or `pageloom-test.txt` under the prefix. The answer says whether it worked.',
      },
    },
  );

export const jobDeliveriesRoutes = routes('/v1/workspaces/:workspaceId/jobs', {
  tag: 'Jobs',
  errors: DeliveryError,
}).get('/:jobId/deliveries', ({ params }) => deliveriesService.ofJob(params.jobId), {
  params: t.Object({ workspaceId: t.String(), jobId: t.String() }),
  guard: read,
  response: t.Array(Delivery),
  detail: { description: "Where the job's file was sent, and how each delivery went." },
});

const Unsubscribed = t.Object({ workspace: t.String(), email: t.String() });

export const publicDeliveryRoutes = routes('/v1/public', {
  tag: 'Delivery',
  errors: DeliveryError,
  public: true,
})
  .get(
    '/downloads/:token',
    async ({ params, redirect }) => {
      const found = await readDownloadToken(params.token);
      if (!found) throw DeliveryError.LINK_INVALID();
      if (found.expired) throw DeliveryError.LINK_EXPIRED();
      return redirect(await deliveriesService.download(found.workspaceId, found.jobId), 302);
    },
    {
      params: t.Object({ token: t.String({ maxLength: 1000 }) }),
      rateLimit: { max: 60, per: '1m' },
      detail: {
        description:
          "A delivery mail's download link: sends the browser on to the file for 15 minutes.",
      },
    },
  )
  .get(
    '/unsubscribe/:token',
    async ({ params }) => {
      const found = await readUnsubscribeToken(params.token);
      if (!found) throw DeliveryError.LINK_INVALID();
      return {
        workspace: await deliveriesService.workspaceName(found.workspaceId),
        email: found.email,
      };
    },
    {
      params: t.Object({ token: t.String({ maxLength: 1000 }) }),
      response: Unsubscribed,
      rateLimit: { max: 60, per: '1m' },
      detail: { description: 'Who an unsubscribe link is for.' },
    },
  )
  .post(
    '/unsubscribe/:token',
    async ({ params, set }) => {
      const found = await readUnsubscribeToken(params.token);
      if (!found) throw DeliveryError.LINK_INVALID();
      set.status = 200;
      return deliveriesService.unsubscribe(found.workspaceId, found.email);
    },
    {
      params: t.Object({ token: t.String({ maxLength: 1000 }) }),
      response: Unsubscribed,
      rateLimit: { max: 20, per: '1m' },
      // A mail client's one-click unsubscribe posts from no page of ours.
      csrf: false,
      detail: {
        description:
          "Stops a workspace's delivery mail to one address (one click, safe to repeat).",
      },
    },
  );
