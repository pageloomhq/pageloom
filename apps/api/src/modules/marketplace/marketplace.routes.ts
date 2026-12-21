import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { ImportResult } from '../imports/imports.schema';
import { TemplateError } from '../templates/templates.schema';
import {
  CataloguePage,
  CatalogueQuery,
  InstallBody,
  Listing,
  ListingParams,
  MarketplaceError,
  NewListing,
  TemplateListingParams,
} from './marketplace.schema';
import { marketplaceService } from './marketplace.service';

const read = workspaceAccess();
// Listing shows a template to every workspace: owners and admins, in the studio.
const manage = workspaceAccess({ workspace: ['update'] });
// Installing makes a template, as an import does.
const write = workspaceAccess({ content: ['write'] });

export const listingRoutes = routes('/v1/workspaces/:workspaceId/templates/:templateId/listing', {
  tag: 'Marketplace',
  errors: { ...MarketplaceError, ...TemplateError },
})
  .put(
    '/',
    async ({ params, body, user, set }) => {
      const listed = await marketplaceService.publish(user.id, params.templateId, body);
      set.status = 200;
      return listed;
    },
    {
      params: TemplateListingParams,
      body: NewListing,
      guard: manage,
      response: Listing,
      bodyLimit: '2mb',
      detail: {
        description:
          'Lists a published version of the template on the marketplace, for any workspace to install a copy of, with its pictures and fonts. Listing again replaces the version. Free; selling templates is not offered yet.',
      },
    },
  )
  .get('/', ({ params }) => marketplaceService.ofTemplate(params.templateId), {
    params: TemplateListingParams,
    guard: read,
    response: Listing,
  })
  .delete('/', ({ params }) => marketplaceService.unlist(params.templateId), {
    params: TemplateListingParams,
    guard: manage,
    detail: { description: 'Takes the template off the marketplace. Installed copies stay.' },
  });

export const marketplaceRoutes = routes('/v1/workspaces/:workspaceId/marketplace', {
  tag: 'Marketplace',
  errors: { ...MarketplaceError, ...TemplateError },
})
  .get('/', ({ query }) => marketplaceService.catalogue(query), {
    params: t.Object({ workspaceId: t.String() }),
    query: CatalogueQuery,
    guard: read,
    response: CataloguePage,
    detail: {
      description:
        'Templates listed by any workspace, most installed first (`sort=new` for the newest), 24 a page; `q` searches names, summaries and tags.',
    },
  })
  .get('/:listingId', ({ params }) => marketplaceService.get(params.listingId), {
    params: ListingParams,
    guard: read,
    response: Listing,
  })
  .get('/:listingId/preview', ({ params }) => marketplaceService.preview(params.listingId), {
    params: ListingParams,
    guard: read,
    detail: { description: 'The first page as a PNG.' },
  })
  .post(
    '/:listingId/install',
    ({ params, body, user }) => marketplaceService.install(user.id, params.listingId, body?.name),
    {
      params: ListingParams,
      body: InstallBody,
      guard: write,
      response: ImportResult,
      bodyLimit: '1mb',
      detail: {
        description:
          "Copies the listed version into this workspace as a new template, with its pictures and fonts. Free. The answer is the new template and the import's report.",
      },
    },
  );

// Platform staff only, and left out of the public reference (adr/0164).
export const marketplaceAdminRoutes = routes('/v1/admin/marketplace', {
  tag: 'Admin',
  errors: MarketplaceError,
}).post(
  '/:listingId/remove',
  async ({ params, set }) => {
    await marketplaceService.remove(params.listingId);
    set.status = 204;
  },
  {
    params: t.Object({ listingId: t.String() }),
    role: 'admin',
    idempotent: false,
    detail: { hide: true },
  },
);
