import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  AddFamily,
  BrandFonts,
  FontError,
  FontFace,
  FontFamily,
  FontList,
  FontParams,
  FontUpload,
  LibraryPage,
  LibraryQuery,
  PreviewQuery,
} from './fonts.schema';
import { fontsService } from './fonts.service';

/** Also for the editor in a partner's iframe (adr/0194). */
const embedRead = workspaceAccess(undefined, { embed: true });
// Fonts go into templates, so adding or deleting one takes an editor (or a `templates` key).
const write = workspaceAccess({ content: ['write'] }, { key: 'templates' });
const embedWrite = workspaceAccess({ content: ['write'] }, { key: 'templates', embed: true });
// Brand fonts apply to every template of the workspace: an admin's choice, like other settings.
const admin = workspaceAccess({ workspace: ['update'] });
const params = t.Object({ workspaceId: t.String() });

export const fontsRoutes = routes('/v1/workspaces/:workspaceId/fonts', {
  tag: 'Fonts',
  errors: FontError,
})
  .get('/', () => fontsService.list(), {
    params,
    guard: embedRead,
    response: FontList,
    detail: {
      description: "The workspace's fonts (My fonts) by family: uploads and Google Fonts copies.",
    },
  })
  .post('/', ({ body, user }) => fontsService.upload(user.id, body.file, body.family), {
    params,
    body: FontUpload,
    guard: embedWrite,
    response: FontFace,
    bodyLimit: '31mb',
    detail: {
      description:
        'Uploads one face (multipart `file`: TTF, OTF, WOFF or WOFF2, at most 30 MB). Its family, weight and style are read from the file; `family` renames it. Fonts that forbid embedding are refused (`font_embedding_forbidden`).',
    },
  })
  .get('/library', ({ query }) => fontsService.library(query), {
    params,
    query: LibraryQuery,
    guard: embedRead,
    response: LibraryPage,
    detail: { description: 'Searches the Google Fonts library: by name, category and script.' },
  })
  .get('/library/preview', ({ query }) => fontsService.preview(query.family), {
    params,
    query: PreviewQuery,
    guard: embedRead,
    detail: {
      description:
        "A small font file with the letters of a library family's name, drawn in that family (only when the library entry has `preview`).",
    },
  })
  .put('/brand', ({ params, body }) => fontsService.setBrand(params.workspaceId, body), {
    params,
    body: BrandFonts,
    guard: admin,
    response: BrandFonts,
    detail: {
      description:
        'Sets the brand fonts: families every template offers first (built in or in My fonts). Owners and admins only.',
    },
  })
  .post('/library', ({ body, user }) => fontsService.add(user.id, body.family, body.styles), {
    params,
    body: AddFamily,
    guard: embedWrite,
    response: FontFamily,
    detail: {
      description:
        'Copies a Google Fonts family (or the given styles) into the workspace once; rendering then never depends on Google.',
    },
  })
  .get('/:fontId/content', ({ params }) => fontsService.content(params.fontId), {
    params: FontParams,
    guard: embedRead,
    detail: { description: 'The font file, for the editor.' },
  })
  .delete(
    '/:fontId',
    async ({ params, set }) => {
      await fontsService.remove(params.fontId);
      set.status = 204;
    },
    { params: FontParams, guard: write },
  );
