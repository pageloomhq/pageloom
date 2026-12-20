// The Pageloom trigger for n8n (build item 5.3c, adr/0170): makes a Pageloom webhook for the
// workflow's URL when it is turned on, and deletes it when it is turned off.
import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from 'n8n-workflow';

const EVENTS = ['job.succeeded', 'job.failed', 'delivery.failed', 'template.published'];

async function call(hooks: IHookFunctions, method: string, path: string, body?: IDataObject) {
  const credentials = await hooks.getCredentials('pageloomApi');
  const base = `${String(credentials.apiUrl).replace(/\/+$/, '')}/v1/workspaces/${String(credentials.workspaceId)}`;
  return hooks.helpers.httpRequestWithAuthentication('pageloomApi', {
    url: `${base}${path}`,
    method,
    ...(body && { body }),
    json: true,
  });
}

export const triggerDescription: INodeTypeDescription = {
  displayName: 'Pageloom Trigger',
  name: 'pageloomTrigger',
  icon: 'file:pageloom.svg',
  group: ['trigger'],
  version: 1,
  description: 'Starts the workflow on Pageloom events',
  defaults: { name: 'Pageloom Trigger' },
  inputs: [],
  outputs: ['main'],
  credentials: [{ name: 'pageloomApi', required: true }],
  webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
  properties: [
    {
      displayName: 'Events',
      name: 'events',
      type: 'multiOptions',
      default: ['job.succeeded'],
      options: EVENTS.map((event) => ({ name: event, value: event })),
    },
  ],
};

export class PageloomTrigger implements INodeType {
  description = triggerDescription;

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (!data.endpointId) return false;
        try {
          await call(this, 'GET', `/webhooks/${String(data.endpointId)}`);
          return true;
        } catch {
          delete data.endpointId;
          return false;
        }
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const url = this.getNodeWebhookUrl('default');
        const made = await call(this, 'POST', '/webhooks', {
          url,
          description: 'n8n workflow',
          events: this.getNodeParameter('events') as string[],
        });
        this.getWorkflowStaticData('node').endpointId = made.id;
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (data.endpointId) {
          await call(this, 'DELETE', `/webhooks/${String(data.endpointId)}`);
          delete data.endpointId;
        }
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const event = this.getBodyData();
    const data = (event.data ?? {}) as IDataObject;
    return {
      workflowData: [
        this.helpers.returnJsonArray({
          eventId: event.id,
          type: event.type,
          createdAt: event.createdAt,
          ...data,
        }),
      ],
    };
  }
}
