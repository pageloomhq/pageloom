import { betterAuth } from '@temenosjs/better-auth';
import { drizzle } from '@temenosjs/drizzle';
import { createApp } from 'temenos';
import { auth } from './auth/auth';
import { workspaceFromPath } from './common/workspace-tenant';
import { db } from './database/db';
import { generateRoutes } from './modules/generate/generate.routes';
import { templatesRoutes } from './modules/templates/templates.routes';
import { workspacesRoutes } from './modules/workspaces/workspaces.routes';

// Plugins go first, then the modules (`tmn gen module <name>` adds them below).
export const app = createApp({
  docs: { title: 'Pageloom API' },
  tenant: workspaceFromPath,
})
  .use(drizzle(db, { tenant: { rls: true } }))
  .use(betterAuth(auth))
  .use(workspacesRoutes)
  .use(templatesRoutes)
  .use(generateRoutes);

// The type the frontend imports for a typed client.
export type App = typeof app;
