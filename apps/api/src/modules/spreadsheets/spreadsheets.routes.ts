import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import { ReadSpreadsheet, SpreadsheetError, SpreadsheetRead } from './spreadsheets.schema';
import { spreadsheetsService } from './spreadsheets.service';

// Reading is a dry run, but it is the first step of a job: the same people and keys may do it.
const start = workspaceAccess({ content: ['write'] }, { key: 'generate' });

export const spreadsheetsRoutes = routes('/v1/workspaces/:workspaceId/spreadsheets', {
  tag: 'Jobs',
  errors: { ...SpreadsheetError, ...TemplateError },
}).post(
  '/read',
  // Reading a file makes nothing: 200, which temenos 1.9 lets a POST choose.
  async ({ body, set }) => {
    const read = await spreadsheetsService.read(body);
    set.status = 200;
    return read;
  },
  {
    params: t.Object({ workspaceId: t.String() }),
    body: ReadSpreadsheet,
    guard: start,
    response: SpreadsheetRead,
    bodyLimit: '11mb',
    idempotent: false,
    detail: {
      description:
        "Reads a CSV, TSV or .xlsx file (multipart `file`) into records for a template: each column goes to a data field (suggested from the header row, or `mapping`), values take the field's type, and rows with the same `groupBy` value become one record whose lists get one item per row. Lists the data check's problems. Changes and charges nothing; send `records` to `POST .../jobs`.",
    },
  },
);
