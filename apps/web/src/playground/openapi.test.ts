import { describe, expect, test } from 'bun:test';
import { curlOf, exampleOf, type OpenApiDocument, operationsOf, urlOf } from './openapi';

const doc: OpenApiDocument = {
  paths: {
    '/v1/workspaces/{workspaceId}/templates': {
      get: {
        tags: ['Templates'],
        parameters: [
          { name: 'workspaceId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'x-trace', in: 'header', schema: { type: 'string' } },
        ],
      },
      post: {
        tags: ['Templates'],
        description: 'Makes a template.',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'mode', 'count', 'data', 'when'],
                properties: {
                  name: { type: 'string' },
                  mode: { type: 'string', enum: ['test', 'live'] },
                  count: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 1 }] },
                  data: { description: 'anything' },
                  when: { $ref: '#/components/schemas/When' },
                  tags: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
    '/v1/admin/workspaces': { get: { tags: ['Admin'] } },
    '/api/auth/sign-out': { post: {} },
  },
  components: { schemas: { When: { type: 'string', format: 'date-time' } } },
};

describe('API playground document', () => {
  test('lists the /v1 operations without staff routes', () => {
    const ops = operationsOf(doc);
    expect(ops.map((op) => op.id)).toEqual([
      'GET /v1/workspaces/{workspaceId}/templates',
      'POST /v1/workspaces/{workspaceId}/templates',
    ]);
    expect(ops[0]?.parameters.map((p) => p.name)).toEqual(['workspaceId', 'q']);
    expect(ops[1]?.description).toBe('Makes a template.');
  });

  test('starts a body with the required fields', () => {
    const body = operationsOf(doc)[1]?.body ?? null;
    expect(exampleOf(body, doc)).toEqual({
      name: '',
      mode: 'test',
      count: 1,
      data: {},
      when: '1970-01-01T00:00:00.000Z',
    });
  });

  test('builds the URL and a curl line without a real key', () => {
    expect(urlOf('/v1/w/{id}/t', { id: 'a b' }, { q: 'x', tag: '' })).toBe('/v1/w/a%20b/t?q=x');
    const curl = curlOf({ method: 'POST', url: 'https://x/v1/t', body: `{"a":"it's"}` });
    expect(curl).toContain('$PAGELOOM_API_KEY');
    expect(curl).toContain(`--data '{"a":"it'\\''s"}'`);
  });
});
