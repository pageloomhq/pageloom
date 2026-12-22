// The studio's routes, written in code (no route generator). Screens other than the template list are
// lazy chunks, so the first visit downloads only the shell and the screen it opens (editor.md, "Loading").
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useRouterState,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import { isLocalPath } from './lib/local-path';
import { sessionQuery, workspacesQuery } from './lib/queries';
import { SignInPage } from './routes/auth';
import { TemplatesPage } from './routes/templates';
import { RumOverlay } from './rum/overlay';
import { setRumRoute } from './rum/rum';
import { WorkspaceShell } from './shell';

/** The template list's filters, kept in the address so a filtered list can be shared. */
export interface TemplateSearch {
  q?: string | undefined;
  folder?: string | undefined;
  tag?: string | undefined;
}

export interface RouterContext {
  queryClient: QueryClient;
}

function Root() {
  // Samples are filed under the matched route's pattern, never the filled-in path.
  const pattern = useRouterState({ select: (state) => state.matches.at(-1)?.fullPath ?? '/' });
  useEffect(() => setRumRoute(pattern), [pattern]);
  return (
    <>
      <Outlet />
      <RumOverlay />
    </>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Root });

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: (search: Record<string, unknown>): { next?: string | undefined } =>
    typeof search.next === 'string' && isLocalPath(search.next) ? { next: search.next } : {},
  component: SignInPage,
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-up',
  // A beta invite's link carries its token (adr/0234).
  validateSearch: (
    search: Record<string, unknown>,
  ): { invite?: string | undefined; next?: string | undefined } => ({
    ...(typeof search.invite === 'string' && { invite: search.invite }),
    ...(typeof search.next === 'string' && isLocalPath(search.next) && { next: search.next }),
  }),
}).lazy(() => import('./routes/sign-up').then((module) => module.Route));

/** `/` opens the first workspace, or signing in. */
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session) throw redirect({ to: '/sign-in' });
    const [first] = await context.queryClient.fetchQuery(workspacesQuery);
    if (!first) throw redirect({ to: '/preview' });
    throw redirect({ to: '/w/$workspaceId/templates', params: { workspaceId: first.id } });
  },
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$workspaceId',
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session) throw redirect({ to: '/sign-in', search: { next: location.href } });
    return { session };
  },
  component: WorkspaceShell,
});

const templatesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/templates',
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; folder?: string; tag?: string } => {
    const out: { q?: string; folder?: string; tag?: string } = {};
    for (const key of ['q', 'folder', 'tag'] as const) {
      if (typeof search[key] === 'string' && search[key]) out[key] = search[key];
    }
    return out;
  },
  component: TemplatesPage,
});

const templateRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/templates/$templateId',
}).lazy(() => import('./routes/template').then((module) => module.Route));

const fillRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/templates/$templateId/fill',
}).lazy(() => import('./routes/fill').then((module) => module.Route));

const bulkRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/templates/$templateId/bulk',
}).lazy(() => import('./routes/bulk').then((module) => module.Route));

const importRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/templates/import',
}).lazy(() => import('./routes/import').then((module) => module.Route));

const keysRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/keys' }).lazy(() =>
  import('./routes/keys').then((module) => module.Route),
);

const usageRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/usage' }).lazy(() =>
  import('./routes/usage').then((module) => module.Route),
);

const schedulesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/schedules',
}).lazy(() => import('./routes/schedules').then((module) => module.Route));

const deliveryRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/delivery',
}).lazy(() => import('./routes/delivery').then((module) => module.Route));

const marketplaceRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/marketplace',
}).lazy(() => import('./routes/marketplace').then((module) => module.Route));

const dataConnectorsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/data',
}).lazy(() => import('./routes/data-connectors').then((module) => module.Route));

/** A delivery mail's unsubscribe link: no session, no workspace frame (adr/0169). */
const unsubscribeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/unsubscribe/$token',
}).lazy(() => import('./routes/unsubscribe').then((module) => module.Route));

const billingRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/billing',
  // Back from a payment page with `?checkout=<id>` (adr/0167).
  validateSearch: (search: Record<string, unknown>): { checkout?: string | undefined } =>
    typeof search.checkout === 'string' ? { checkout: search.checkout } : {},
}).lazy(() => import('./routes/billing').then((module) => module.Route));

/** The mock payments provider's page; no session needed, like a provider's own page. */
const mockCheckoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/billing/mock-checkout/$checkoutId',
}).lazy(() => import('./routes/mock-checkout').then((module) => module.Route));

const playgroundRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/playground',
}).lazy(() => import('./routes/playground').then((module) => module.Route));

const archiveRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/archive' }).lazy(
  () => import('./routes/archive').then((module) => module.Route),
);

const ssoRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/sso' }).lazy(() =>
  import('./routes/sso').then((module) => module.Route),
);

const membersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/members',
}).lazy(() => import('./routes/members').then((module) => module.Route));

/** An invitation to a workspace, from its mail (adr/0237). */
const joinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/join/$invitationId',
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session) throw redirect({ to: '/sign-in', search: { next: location.href } });
    return { session };
  },
}).lazy(() => import('./routes/join').then((module) => module.Route));

const auditRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/audit' }).lazy(() =>
  import('./routes/audit').then((module) => module.Route),
);

/** The designer takes the whole window, so it stands outside the workspace frame. */
const editorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$workspaceId/templates/$templateId/edit',
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session) throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
}).lazy(() => import('./routes/editor').then((module) => module.Route));

/** Platform staff only (adr/0164); the page shows not-found to everyone else. */
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session) throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
}).lazy(() => import('./routes/admin').then((module) => module.Route));

/** A public form link: no session, no workspace frame (adr/0163). */
const publicFormRoute = createRoute({ getParentRoute: () => rootRoute, path: '/f/$token' }).lazy(
  () => import('./routes/public-form').then((module) => module.Route),
);

/** A signer's link: no session, no workspace frame (adr/0222). */
const signingRoute = createRoute({ getParentRoute: () => rootRoute, path: '/s/$token' }).lazy(() =>
  import('./routes/signing').then((module) => module.Route),
);

/** The designer in a partner's iframe with an embed token: no session, no frame (adr/0194). */
const embedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/embed/$workspaceId/$templateId',
}).lazy(() => import('./routes/embed').then((module) => module.Route));

const previewRoute = createRoute({ getParentRoute: () => rootRoute, path: '/preview' }).lazy(() =>
  import('./routes/preview').then((module) => module.Route),
);

const routeTree = rootRoute.addChildren([
  indexRoute,
  signInRoute,
  signUpRoute,
  workspaceRoute.addChildren([
    templatesRoute,
    importRoute,
    templateRoute,
    fillRoute,
    bulkRoute,
    keysRoute,
    usageRoute,
    schedulesRoute,
    deliveryRoute,
    dataConnectorsRoute,
    marketplaceRoute,
    billingRoute,
    archiveRoute,
    auditRoute,
    ssoRoute,
    membersRoute,
    playgroundRoute,
  ]),
  editorRoute,
  adminRoute,
  joinRoute,
  publicFormRoute,
  signingRoute,
  mockCheckoutRoute,
  unsubscribeRoute,
  previewRoute,
  embedRoute,
]);

export function createStudioRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent' });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>;
  }
}
