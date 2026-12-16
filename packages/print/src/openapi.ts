// The OpenAPI document `GET /openapi.json` serves (adr/0111). Print options are described loosely: the
// package's types and README are the reference, and the server validates every request the same way.

const error = {
  description: 'An error with a stable code',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'print.invalid_options' },
              message: { type: 'string' },
              path: { type: 'string', example: 'page.margins.top' },
            },
          },
        },
      },
    },
  },
};

export const OPENAPI = {
  openapi: '3.1.0',
  info: {
    title: 'Pageloom print server',
    version: '0.2.0',
    description: 'HTML to PDF without a browser: @pageloom/print over HTTP.',
  },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
  },
  security: [{ bearer: [] }],
  paths: {
    '/v1/print': {
      post: {
        summary: 'Print HTML to PDF',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['html'],
                properties: {
                  html: { type: 'string' },
                  header: { type: 'object' },
                  footer: { type: 'object' },
                  page: { type: 'object' },
                  data: { type: 'object' },
                  images: { type: 'object' },
                  fonts: { type: 'array' },
                  metadata: { type: 'object' },
                  output: { type: 'object' },
                  limits: { type: 'object' },
                },
                additionalProperties: true,
              },
            },
            'text/html': { schema: { type: 'string' } },
          },
        },
        responses: {
          '200': {
            description:
              'The PDF; with Accept: application/json, the result with the PDF in base64',
            headers: {
              'x-pageloom-pages': { schema: { type: 'integer' } },
              'x-pageloom-hash': { schema: { type: 'string' } },
              'x-pageloom-warnings': { schema: { type: 'integer' } },
            },
            content: {
              'application/pdf': { schema: { type: 'string', format: 'binary' } },
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    pdf: { type: 'string', contentEncoding: 'base64' },
                    pages: { type: 'integer' },
                    hash: { type: 'string' },
                    warnings: { type: 'array', items: { type: 'object' } },
                    timings: { type: 'object' },
                  },
                },
              },
            },
          },
          '400': error,
          '401': error,
          '413': error,
          '422': error,
          '500': error,
          '503': error,
          '504': error,
        },
      },
    },
    '/health': {
      get: {
        summary: 'Health check (no token needed)',
        security: [],
        responses: { '200': { description: 'The server is up' } },
      },
    },
    '/metrics': {
      get: {
        summary: 'Prometheus metrics',
        responses: { '200': { description: 'Metrics in Prometheus text format' } },
      },
    },
    '/openapi.json': {
      get: { summary: 'This document', responses: { '200': { description: 'OpenAPI 3.1' } } },
    },
  },
} as const;
