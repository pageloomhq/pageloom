// Pageloom for Zapier (build item 5.3c, adr/0170): a Zapier Platform app written as a plain
// definition, so it needs no package here. Publishing it (`zapier push`, with zapier-platform-core)
// waits for hosting and Akhil's go-ahead. Every call carries the user's API key; the workspace comes
// from `GET /v1/key`.

const API_URL_HELP = 'The address of your Pageloom API, such as https://api.example.com.';

const base = (bundle) => String(bundle.authData.apiUrl || '').replace(/\/+$/, '');

/** Adds the key to every request. */
const addKey = (request, _z, bundle) => {
  request.headers = { ...request.headers, authorization: `Bearer ${bundle.authData.apiKey}` };
  return request;
};

/** Turns Pageloom's error answers into Zapier errors with their message. */
const checkAnswer = (response, z) => {
  if (response.status >= 400) {
    let body = {};
    try {
      body =
        typeof response.json === 'object' && response.json
          ? response.json
          : JSON.parse(response.content);
    } catch {
      body = {};
    }
    const message = body.message || `Pageloom answered ${response.status}.`;
    if (response.status === 401) throw new z.errors.RefreshAuthError(message);
    throw new z.errors.Error(message, body.code || `HTTP_${response.status}`, response.status);
  }
  return response;
};

/** The key's workspace, asked once per run. */
async function workspace(z, bundle) {
  bundle.meta = bundle.meta || {};
  if (!bundle.meta.pageloomWorkspace) {
    const response = await z.request({ url: `${base(bundle)}/v1/key` });
    bundle.meta.pageloomWorkspace = response.data.workspaceId;
  }
  return bundle.meta.pageloomWorkspace;
}

const ws = async (z, bundle, path) =>
  `${base(bundle)}/v1/workspaces/${await workspace(z, bundle)}${path}`;

/** Data typed as JSON, or line items Zapier passes as an object. */
function dataOf(input) {
  if (input === undefined || input === null || input === '') return {};
  if (typeof input === 'string') return JSON.parse(input);
  return input;
}

const authentication = {
  type: 'custom',
  fields: [
    { key: 'apiUrl', label: 'API address', required: true, helpText: API_URL_HELP },
    {
      key: 'apiKey',
      label: 'API key',
      required: true,
      type: 'password',
      helpText: 'An sk_live_ or sk_test_ key from API keys in the Pageloom studio.',
    },
  ],
  test: async (z, bundle) => (await z.request({ url: `${base(bundle)}/v1/key` })).data,
  connectionLabel: '{{workspaceName}} ({{name}})',
};

const templateList = {
  key: 'template_list',
  noun: 'Template',
  display: { label: 'List templates', description: 'Fills the template menus.', hidden: true },
  operation: {
    perform: async (z, bundle) => {
      const response = await z.request({ url: await ws(z, bundle, '/templates') });
      return response.data.map((t) => ({ id: t.id, name: t.name }));
    },
  },
};

const templateField = {
  key: 'templateId',
  label: 'Template',
  required: true,
  dynamic: 'template_list.id.name',
};

const jobFinished = {
  key: 'job_finished',
  noun: 'Job',
  display: {
    label: 'Bulk Job Finished',
    description: 'Triggers when a bulk job succeeds or fails.',
  },
  operation: {
    type: 'hook',
    performSubscribe: async (z, bundle) => {
      const response = await z.request({
        url: await ws(z, bundle, '/webhooks'),
        method: 'POST',
        body: {
          url: bundle.targetUrl,
          description: 'Zapier: bulk job finished',
          events: ['job.succeeded', 'job.failed'],
        },
      });
      return { id: response.data.id };
    },
    performUnsubscribe: async (z, bundle) => {
      await z.request({
        url: await ws(z, bundle, `/webhooks/${bundle.subscribeData.id}`),
        method: 'DELETE',
      });
      return {};
    },
    // Pageloom sends { id, type, createdAt, workspaceId, data }.
    perform: async (_z, bundle) => {
      const event = bundle.cleanedRequest;
      return [{ id: event.id, type: event.type, createdAt: event.createdAt, ...event.data }];
    },
    performList: async (z, bundle) => {
      const response = await z.request({ url: await ws(z, bundle, '/jobs') });
      return response.data
        .filter((job) => job.status === 'succeeded' || job.status === 'failed')
        .map((job) => ({
          id: job.id,
          type: `job.${job.status}`,
          createdAt: job.finishedAt,
          jobId: job.id,
          templateId: job.templateId,
          records: job.records,
          pages: job.pages,
        }));
    },
    sample: {
      id: '0193f1c4-0000-7000-8000-000000000001',
      type: 'job.succeeded',
      createdAt: '2026-12-20T10:00:00.000Z',
      jobId: '0193f1c4-0000-7000-8000-000000000002',
      templateId: '0193f1c4-0000-7000-8000-000000000003',
      records: 12,
      pages: 12,
    },
  },
};

const generatePdf = {
  key: 'generate_pdf',
  noun: 'PDF',
  display: {
    label: 'Generate PDF',
    description: 'Fills a published template with data and makes a PDF file.',
  },
  operation: {
    inputFields: [
      templateField,
      {
        key: 'data',
        label: 'Data (JSON)',
        type: 'text',
        required: true,
        helpText: 'The data the template is filled with, as JSON.',
      },
      {
        key: 'environment',
        label: 'Environment',
        choices: { production: 'Production', staging: 'Staging' },
        default: 'production',
      },
      { key: 'fileName', label: 'File name', required: false },
    ],
    perform: async (z, bundle) => {
      const url = await ws(z, bundle, `/templates/${bundle.inputData.templateId}/generate`);
      const response = await z.request({
        url,
        method: 'POST',
        raw: true,
        body: {
          data: dataOf(bundle.inputData.data),
          environment: bundle.inputData.environment || 'production',
          ...(bundle.inputData.fileName && { fileName: bundle.inputData.fileName }),
        },
      });
      const name = `${bundle.inputData.fileName || 'document'}`.replace(/\.pdf$/i, '');
      return {
        file: z.stashFile(response, undefined, `${name}.pdf`, 'application/pdf'),
        fileName: `${name}.pdf`,
        pages: Number(response.headers.get('x-pageloom-pages') || 0) || null,
      };
    },
    sample: { file: 'https://zapier.example/hydrated-file', fileName: 'invoice.pdf', pages: 1 },
  },
};

const startJob = {
  key: 'start_job',
  noun: 'Job',
  display: {
    label: 'Start Bulk Job',
    description: 'Makes many PDFs from a list of records, as a zip or one merged PDF.',
  },
  operation: {
    inputFields: [
      templateField,
      {
        key: 'records',
        label: 'Records (JSON list)',
        type: 'text',
        required: true,
      },
      {
        key: 'output',
        label: 'Output',
        choices: { zip: 'A zip, one PDF per record', merged: 'One merged PDF' },
        default: 'zip',
      },
      { key: 'fileName', label: 'File name', required: false },
      {
        key: 'deliverTo',
        label: 'Delivery target IDs',
        list: true,
        required: false,
        helpText: 'Email lists or buckets from Delivery in the studio.',
      },
    ],
    perform: async (z, bundle) => {
      const records = dataOf(bundle.inputData.records);
      const response = await z.request({
        url: await ws(z, bundle, '/jobs'),
        method: 'POST',
        body: {
          templateId: bundle.inputData.templateId,
          environment: 'production',
          output: bundle.inputData.output || 'zip',
          records: Array.isArray(records) ? records : [records],
          ...(bundle.inputData.fileName && { fileName: bundle.inputData.fileName }),
          ...(bundle.inputData.deliverTo?.length && { deliverTo: bundle.inputData.deliverTo }),
        },
      });
      return response.data;
    },
    sample: { id: '0193f1c4-0000-7000-8000-000000000002', status: 'queued', records: 12 },
  },
};

module.exports = {
  version: '0.1.0',
  platformVersion: '17.0.0',
  authentication,
  beforeRequest: [addKey],
  afterResponse: [checkAnswer],
  triggers: { [templateList.key]: templateList, [jobFinished.key]: jobFinished },
  creates: { [generatePdf.key]: generatePdf, [startJob.key]: startJob },
};
