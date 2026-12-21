import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { SpreadsheetError } from '../spreadsheets/spreadsheets.schema';
import { TemplateError } from '../templates/templates.schema';
import {
  Connector,
  ConnectorChanges,
  ConnectorError,
  ConnectorParams,
  NewConnector,
  Preview,
  PreviewRequest,
} from './connectors.schema';
import { connectorsService } from './connectors.service';

const read = workspaceAccess();
// Connectors hold keys and tokens: owners and admins, in the studio (no API keys).
const manage = workspaceAccess({ workspace: ['update'] });
// A preview reads what a job would; it takes the same role as starting one.
const use = workspaceAccess({ content: ['write'] }, { key: 'generate' });
const params = t.Object({ workspaceId: t.String() });

export const connectorsRoutes = routes('/v1/workspaces/:workspaceId/data-connectors', {
  tag: 'Data connectors',
  errors: { ...ConnectorError, ...SpreadsheetError, ...TemplateError },
})
  .get('/', () => connectorsService.list(), {
    params,
    guard: read,
    response: t.Array(Connector),
    detail: {
      description:
        "The workspace's data connectors: web links, Airtable tables and Google Sheets tabs that jobs and schedules read records from.",
    },
  })
  .post('/', ({ body, user }) => connectorsService.create(user.id, body), {
    params,
    body: NewConnector,
    guard: manage,
    response: Connector,
    detail: {
      description:
        'Makes a data connector. A job or schedule names it instead of sending records; it is read each time. Secrets (a header value, an Airtable token) are kept encrypted and never shown again.',
    },
  })
  .get('/:connectorId', ({ params }) => connectorsService.get(params.connectorId), {
    params: ConnectorParams,
    guard: read,
    response: Connector,
  })
  .patch(
    '/:connectorId',
    ({ params, body }) => connectorsService.update(params.connectorId, body),
    { params: ConnectorParams, body: ConnectorChanges, guard: manage, response: Connector },
  )
  .delete('/:connectorId', ({ params }) => connectorsService.remove(params.connectorId), {
    params: ConnectorParams,
    guard: manage,
  })
  .post(
    '/:connectorId/preview',
    async ({ params, body, set }) => {
      const preview = await connectorsService.preview(params.connectorId, body);
      set.status = 200;
      return preview;
    },
    {
      params: ConnectorParams,
      body: PreviewRequest,
      guard: use,
      response: Preview,
      idempotent: false,
      rateLimit: { max: 30, per: '10m' },
      detail: {
        description:
          'Reads the connector for a template, as a job would, and answers the columns, how they map to the data, how many records there are and the first 20. Changes and charges nothing.',
      },
    },
  );
