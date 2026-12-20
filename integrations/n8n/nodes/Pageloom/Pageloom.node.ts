// The Pageloom node for n8n (build item 5.3c, adr/0170), declarative: generate one PDF, or start a
// bulk job. Requests go to the credential's API address with its key.
import type { INodeType, INodeTypeDescription } from 'n8n-workflow';

const workspace = '/v1/workspaces/{{$credentials.workspaceId}}';

export const description: INodeTypeDescription = {
  displayName: 'Pageloom',
  name: 'pageloom',
  icon: 'file:pageloom.svg',
  group: ['transform'],
  version: 1,
  subtitle: '={{$parameter["operation"]}}',
  description: 'Make PDFs from Pageloom templates',
  defaults: { name: 'Pageloom' },
  inputs: ['main'],
  outputs: ['main'],
  credentials: [{ name: 'pageloomApi', required: true }],
  requestDefaults: { baseURL: '={{$credentials.apiUrl}}', json: true },
  properties: [
    {
      displayName: 'Operation',
      name: 'operation',
      type: 'options',
      noDataExpression: true,
      default: 'generate',
      options: [
        {
          name: 'Generate PDF',
          value: 'generate',
          action: 'Generate a PDF',
          routing: {
            request: {
              method: 'POST',
              url: `=${workspace}/templates/{{$parameter.templateId}}/generate`,
              encoding: 'arraybuffer',
              json: true,
              body: {
                data: '={{JSON.parse(typeof $parameter.data === "string" ? $parameter.data : JSON.stringify($parameter.data))}}',
                environment: '={{$parameter.environment}}',
              },
            },
            output: {
              postReceive: [{ type: 'binaryData', properties: { destinationProperty: 'data' } }],
            },
          },
        },
        {
          name: 'Start Bulk Job',
          value: 'startJob',
          action: 'Start a bulk job',
          routing: {
            request: {
              method: 'POST',
              url: `=${workspace}/jobs`,
              body: {
                templateId: '={{$parameter.templateId}}',
                environment: '={{$parameter.environment}}',
                output: '={{$parameter.output}}',
                records:
                  '={{JSON.parse(typeof $parameter.records === "string" ? $parameter.records : JSON.stringify($parameter.records))}}',
              },
            },
          },
        },
      ],
    },
    {
      displayName: 'Template Name or ID',
      name: 'templateId',
      type: 'options',
      default: '',
      required: true,
      description:
        'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      typeOptions: {
        loadOptions: {
          routing: {
            request: { method: 'GET', url: `=${workspace}/templates` },
            output: {
              postReceive: [
                {
                  type: 'setKeyValue',
                  properties: { name: '={{$responseItem.name}}', value: '={{$responseItem.id}}' },
                },
              ],
            },
          },
        },
      },
    },
    {
      displayName: 'Data (JSON)',
      name: 'data',
      type: 'json',
      default: '{}',
      displayOptions: { show: { operation: ['generate'] } },
    },
    {
      displayName: 'Records (JSON List)',
      name: 'records',
      type: 'json',
      default: '[]',
      displayOptions: { show: { operation: ['startJob'] } },
    },
    {
      displayName: 'Output',
      name: 'output',
      type: 'options',
      default: 'zip',
      options: [
        { name: 'A Zip, One PDF per Record', value: 'zip' },
        { name: 'One Merged PDF', value: 'merged' },
      ],
      displayOptions: { show: { operation: ['startJob'] } },
    },
    {
      displayName: 'Environment',
      name: 'environment',
      type: 'options',
      default: 'production',
      options: [
        { name: 'Production', value: 'production' },
        { name: 'Staging', value: 'staging' },
      ],
    },
  ],
};

export class Pageloom implements INodeType {
  description = description;
}
