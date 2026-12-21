import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  Delivery,
  DeliveryParams,
  Endpoint,
  EndpointParams,
  EndpointPatch,
  EndpointWithSecret,
  NewEndpoint,
  WebhookError,
} from './webhooks.schema';
import {
  deliverWebhook,
  requeueDeliveriesCron,
  webhookListeners,
  webhooksService,
} from './webhooks.service';

// Webhooks send workspace events out, so they are set up by owners and admins.
const manage = workspaceAccess({ workspace: ['update'] }, { key: 'webhooks' });
const params = t.Object({ workspaceId: t.String() });

export const webhooksRoutes = routes('/v1/workspaces/:workspaceId/webhooks', {
  tag: 'Webhooks',
  errors: WebhookError,
})
  .use(deliverWebhook)
  .use(webhookListeners)
  .use(requeueDeliveriesCron)
  .post('/', ({ body, user }) => webhooksService.create(user.id, body), {
    params,
    body: NewEndpoint,
    guard: manage,
    response: EndpointWithSecret,
    detail: {
      description:
        'Adds an endpoint. Its signing secret is in this answer only. Deliveries are signed: `Pageloom-Signature: t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<body>">`.',
    },
  })
  .get('/', () => webhooksService.list(), {
    params,
    guard: manage,
    response: t.Array(Endpoint),
  })
  .get('/:endpointId', ({ params }) => webhooksService.get(params.endpointId), {
    params: EndpointParams,
    guard: manage,
    response: Endpoint,
  })
  .patch('/:endpointId', ({ params, body }) => webhooksService.update(params.endpointId, body), {
    params: EndpointParams,
    body: EndpointPatch,
    guard: manage,
    response: Endpoint,
    detail: { description: 'Changes the URL, events or description; `status: active` resumes it.' },
  })
  .delete(
    '/:endpointId',
    async ({ params, set }) => {
      await webhooksService.remove(params.endpointId);
      set.status = 204;
    },
    { params: EndpointParams, guard: manage },
  )
  .post('/:endpointId/rotate-secret', ({ params }) => webhooksService.rotate(params.endpointId), {
    params: EndpointParams,
    guard: manage,
    response: EndpointWithSecret,
    detail: {
      description: 'A new secret, in this answer only; the old one also signs for 24 hours.',
    },
  })
  .post('/:endpointId/test', ({ params }) => webhooksService.test(params.endpointId), {
    params: EndpointParams,
    guard: manage,
    response: t.Object({ eventId: t.String() }),
    detail: { description: 'Sends a `webhook.test` event to this endpoint.' },
  })
  .get('/:endpointId/deliveries', ({ params }) => webhooksService.deliveries(params.endpointId), {
    params: EndpointParams,
    guard: manage,
    response: t.Array(Delivery),
  })
  .post(
    '/:endpointId/deliveries/:deliveryId/replay',
    ({ params }) =>
      webhooksService.replay(params.workspaceId, params.endpointId, params.deliveryId),
    {
      params: DeliveryParams,
      guard: manage,
      response: t.Object({ deliveryId: t.String(), eventId: t.String() }),
      detail: { description: 'Sends the event again, with the same event id.' },
    },
  );
