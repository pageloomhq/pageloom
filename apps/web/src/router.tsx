// The studio's routes, written in code (no route generator). Each feature is its own lazy chunk, so the
// first visit downloads only the shell and the screen it opens (docs/design/editor.md, "Loading").
import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter } from '@tanstack/react-router';
import { HomePage } from './routes/home';
import { AppShell } from './shell';

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: AppShell });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });

const previewRoute = createRoute({ getParentRoute: () => rootRoute, path: '/preview' }).lazy(() =>
  import('./routes/preview').then((module) => module.Route),
);

const routeTree = rootRoute.addChildren([homeRoute, previewRoute]);

export function createStudioRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent' });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>;
  }
}
