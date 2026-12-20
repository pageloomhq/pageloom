import { routes } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  ArchivedDocument,
  ArchiveError,
  ArchivePage,
  ArchiveParams,
  ArchiveQuery,
} from './archive.schema';
import { archiveService } from './archive.service';

// Archived documents hold customer data: owners and admins only, as for the audit log; keys with the
// `audit` scope may list and download (adr/0187). Deleting is for people.
const read = workspaceAccess({ audit: ['read'] }, { key: 'audit' });

export const archiveRoutes = routes('/v1/workspaces/:workspaceId/archive', {
  tag: 'Archive',
  errors: ArchiveError,
})
  .get('/', ({ query }) => archiveService.list(query), {
    query: ArchiveQuery,
    guard: read,
    response: ArchivePage,
    detail: {
      description:
        'Archived PDFs, newest first, by template, reference and date. Turn the archive on with `archiveDays` in the workspace settings.',
    },
  })
  .get('/:documentId/file', ({ params }) => archiveService.file(params.documentId), {
    params: ArchiveParams,
    guard: read,
    detail: { description: 'The archived file. Each download is in the audit log.' },
  })
  .delete('/:documentId', ({ params }) => archiveService.remove(params.documentId), {
    params: ArchiveParams,
    guard: workspaceAccess({ workspace: ['update'] }),
    response: ArchivedDocument,
    detail: { description: 'Deletes the document and its file now, before its retention ends.' },
  });
