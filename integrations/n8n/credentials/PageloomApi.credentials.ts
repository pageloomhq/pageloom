// The n8n credential for Pageloom (build item 5.3c, adr/0170): the API address and a key, tested
// with `GET /v1/key`.
import type { ICredentialType, INodeProperties } from 'n8n-workflow';

const properties: INodeProperties[] = [
  {
    displayName: 'API Address',
    name: 'apiUrl',
    type: 'string',
    default: '',
    placeholder: 'https://api.example.com',
    required: true,
  },
  {
    displayName: 'API Key',
    name: 'apiKey',
    type: 'string',
    typeOptions: { password: true },
    default: '',
    required: true,
    description: 'An sk_live_ or sk_test_ key from API keys in the Pageloom studio',
  },
  {
    displayName: 'Workspace ID',
    name: 'workspaceId',
    type: 'string',
    default: '',
    required: true,
    description: 'Shown by GET /v1/key, and in the studio’s address bar after /w/',
  },
];

export class PageloomApi implements ICredentialType {
  name = 'pageloomApi';
  displayName = 'Pageloom API';
  properties = properties;
  authenticate = {
    type: 'generic',
    properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
  };
  test = {
    request: { baseURL: '={{$credentials.apiUrl}}', url: '/v1/key' },
  };
}
