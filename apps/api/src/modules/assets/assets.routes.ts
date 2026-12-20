import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  Asset,
  AssetError,
  AssetPage,
  AssetParams,
  AssetQuery,
  ContentQuery,
  Import,
  LinkedQuery,
  Upload,
} from './assets.schema';
import { assetsService } from './assets.service';

const read = workspaceAccess();
// Assets go into templates, so adding or deleting one takes an editor (or a `templates` key).
const write = workspaceAccess({ content: ['write'] }, { key: 'templates' });
const params = t.Object({ workspaceId: t.String() });

export const assetsRoutes = routes('/v1/workspaces/:workspaceId/assets', {
  tag: 'Assets',
  errors: AssetError,
})
  .post('/', ({ body, user }) => assetsService.upload(user.id, body.file, body.name), {
    params,
    body: Upload,
    guard: write,
    response: Asset,
    bodyLimit: '21mb',
    detail: {
      description:
        'Uploads an image (multipart `file`, at most 20 MB): JPEG, PNG, WebP, AVIF, TIFF, BMP or GIF. It is cleaned once: turned upright, metadata removed, kept as JPEG or made PNG. The same file twice is the same asset.',
    },
  })
  .post('/import', ({ body, user }) => assetsService.import(user.id, body.url, body.name), {
    params,
    body: Import,
    guard: write,
    response: Asset,
    detail: {
      description:
        'Copies an image from an https link once (at most 15 MB, 3 redirects, 10 s). Private and internal addresses are refused (`image_blocked`).',
    },
  })
  .get('/', ({ query }) => assetsService.list(query), {
    params,
    query: AssetQuery,
    guard: read,
    response: AssetPage,
  })
  .get('/linked', ({ query }) => assetsService.linked(query.url), {
    params,
    query: LinkedQuery,
    guard: read,
    detail: {
      description:
        'A "keep it linked" picture as a PDF would get it now, for previews: fetched through the SSRF-safe fetcher (cached 24 hours per workspace, revalidated) and cleaned, not stored as an asset. Failures are `IMAGE_REJECTED` with the code.',
    },
  })
  .get('/:assetId', ({ params }) => assetsService.get(params.assetId), {
    params: AssetParams,
    guard: read,
    response: Asset,
  })
  .get(
    '/:assetId/content',
    ({ params, query }) => assetsService.content(params.assetId, query.variant),
    {
      params: AssetParams,
      query: ContentQuery,
      guard: read,
      detail: {
        description:
          'The file: `normalized` (default, what PDFs embed), `original` (as uploaded, a download) or `thumb` (256 px WebP).',
      },
    },
  )
  .delete(
    '/:assetId',
    async ({ params, set }) => {
      await assetsService.remove(params.assetId);
      set.status = 204;
    },
    { params: AssetParams, guard: write },
  );
