// The few n8n-workflow types the nodes use, so they typecheck here without the package. Publishing
// the community node (`n8n-nodes-pageloom`) needs n8n-workflow as a peer dependency: ask Akhil then.
declare module 'n8n-workflow' {
  export type IDataObject = { [key: string]: unknown };
  export interface INodeProperties {
    displayName: string;
    name: string;
    type: string;
    default: unknown;
    [key: string]: unknown;
  }
  export interface ICredentialType {
    name: string;
    displayName: string;
    documentationUrl?: string;
    properties: INodeProperties[];
    authenticate?: unknown;
    test?: unknown;
  }
  export interface INodeTypeDescription {
    displayName: string;
    name: string;
    group: string[];
    version: number;
    description: string;
    defaults: { name: string };
    inputs: string[];
    outputs: string[];
    properties: INodeProperties[];
    [key: string]: unknown;
  }
  export interface IHttpRequestOptions {
    url: string;
    method?: string;
    body?: unknown;
    json?: boolean;
  }
  export interface IHookFunctions {
    getNodeWebhookUrl(name: string): string | undefined;
    getWorkflowStaticData(type: 'node'): IDataObject;
    getNodeParameter(name: string): unknown;
    getCredentials(type: string): Promise<IDataObject>;
    helpers: {
      httpRequestWithAuthentication(
        credentials: string,
        options: IHttpRequestOptions,
      ): Promise<any>;
    };
  }
  export interface IWebhookFunctions {
    getBodyData(): IDataObject;
    helpers: { returnJsonArray(items: IDataObject | IDataObject[]): unknown[] };
  }
  export interface IWebhookResponseData {
    workflowData?: unknown[][];
  }
  export interface INodeType {
    description: INodeTypeDescription;
    webhookMethods?: {
      default: {
        checkExists(this: IHookFunctions): Promise<boolean>;
        create(this: IHookFunctions): Promise<boolean>;
        delete(this: IHookFunctions): Promise<boolean>;
      };
    };
    webhook?(this: IWebhookFunctions): Promise<IWebhookResponseData>;
  }
}
