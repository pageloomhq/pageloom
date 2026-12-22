import { apiKeys } from '@temenosjs/api-keys';
import { betterAuth } from '@temenosjs/better-auth';
import { drizzle } from '@temenosjs/drizzle';
import { createApp, tenantFromPath } from 'temenos';
import { findApiKey } from './auth/api-keys';
import { auth } from './auth/auth';
import { mockAi } from './common/ai/mock-ai';
import { mockPayments } from './common/billing/mock-payments';
import { mockMail } from './common/delivery/mock-mail';
import { cache, files, queue } from './common/infra';
import { outboxCleanupCron } from './common/outbox';
import { env } from './config/env';
import { db } from './database/db';
import { outboxEvents } from './database/schema';
import { adminRoutes } from './modules/admin/admin.routes';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { apiKeysRoutes, currentKeyRoutes } from './modules/api-keys/api-keys.routes';
import { approvalsRoutes } from './modules/approvals/approvals.routes';
import { archiveRoutes } from './modules/archive/archive.routes';
import { assetsRoutes } from './modules/assets/assets.routes';
import { assistantRoutes } from './modules/assistant/assistant.routes';
import { auditRoutes } from './modules/audit/audit.routes';
import { billingRoutes, catalogueRoutes } from './modules/billing/billing.routes';
import { bundlesRoutes } from './modules/bundles/bundles.routes';
import { commentsRoutes } from './modules/comments/comments.routes';
import { connectorsRoutes } from './modules/connectors/connectors.routes';
import { creditsAdminRoutes, creditsRoutes } from './modules/credits/credits.routes';
import {
  deliveriesRoutes,
  jobDeliveriesRoutes,
  publicDeliveryRoutes,
} from './modules/deliveries/deliveries.routes';
import { designCheckRoutes } from './modules/design-check/design-check.routes';
import { embedsRoutes } from './modules/embeds/embeds.routes';
import { feedbackAdminRoutes, feedbackRoutes } from './modules/feedback/feedback.routes';
import { fontsRoutes } from './modules/fonts/fonts.routes';
import { generateRoutes } from './modules/generate/generate.routes';
import { htmlRoutes } from './modules/html/html.routes';
import { importsRoutes } from './modules/imports/imports.routes';
import { invitesAdminRoutes, signUpRoutes } from './modules/invites/invites.routes';
import { jobsRoutes } from './modules/jobs/jobs.routes';
import { liveSocket } from './modules/live/live.routes';
import {
  listingRoutes,
  marketplaceAdminRoutes,
  marketplaceRoutes,
} from './modules/marketplace/marketplace.routes';
import { pdfToolsRoutes } from './modules/pdf-tools/pdf-tools.routes';
import { publicFormsRoutes, publicLinksRoutes } from './modules/public-links/public-links.routes';
import { regressionRoutes } from './modules/regression/regression.routes';
import { rumRoutes } from './modules/rum/rum.routes';
import { schedulesRoutes } from './modules/schedules/schedules.routes';
import { signingPublicRoutes, signingRoutes } from './modules/signing/signing.routes';
import { spreadsheetsRoutes } from './modules/spreadsheets/spreadsheets.routes';
import { startersRoutes } from './modules/starters/starters.routes';
import { suggestionsRoutes } from './modules/suggestions/suggestions.routes';
import { templatesRoutes } from './modules/templates/templates.routes';
import { webhooksRoutes } from './modules/webhooks/webhooks.routes';
import { workspacesRoutes } from './modules/workspaces/workspaces.routes';

// Plugins go first, then the modules (`tmn gen module <name>` adds them below).
export const app = createApp({
  // The API reference is public in production too: developers read it at /docs (adr/0149).
  docs: { title: 'Pageloom API', version: '1.0.0', enabled: true },
  // The workspace in `/v1/workspaces/:workspaceId/...` is the client's word: `workspaceAccess()`, the
  // guard on every such route, checks membership before anything else runs.
  tenant: tenantFromPath('/v1/workspaces'),
  security: {
    rateLimit: { max: env.RATE_LIMIT_PER_MINUTE, per: '1m' },
    // Client addresses (rate limits, audit) come from X-Forwarded-For only behind known proxies (adr/0198).
    trustProxy: env.TRUST_PROXY > 0 ? env.TRUST_PROXY : false,
  },
  // Prometheus figures (adr/0213); scrapers send METRICS_TOKEN as a bearer token.
  ops: { metrics: true },
})
  // With the outbox, a job added inside `transaction()` commits with the data and reaches the queue
  // even when Redis is down at that moment (adr/0238).
  .use(drizzle(db, { tenant: { rls: true }, outbox: outboxEvents }))
  .use(
    betterAuth(auth, {
      rateLimit: { perAddress: { max: env.AUTH_RATE_LIMIT_PER_MINUTE, per: '1m' } },
    }),
  )
  // Scripts and servers sign in with keys; a request with a key is answered by this plugin alone (adr/0141).
  // `pl_embed_` tokens open one template in a partner's iframe (adr/0194).
  .use(apiKeys({ find: findApiKey, prefix: ['sk_live', 'sk_test', 'pl_embed'] }))
  .use(cache)
  // With RUN_JOBS=false the api only adds jobs and `src/worker.ts` runs them (adr/0136).
  .use(queue({ process: env.RUN_JOBS }))
  .use(files)
  .use(outboxCleanupCron)
  // Payments stay mocked until the product is complete (adr/0167).
  .use(mockPayments({ checkoutUrl: `${env.STUDIO_URL}/billing/mock-checkout` }))
  .use(mockMail())
  // The assistant's model (adr/0171): mocked until the product is complete.
  .use(mockAi())
  .use(workspacesRoutes)
  .use(templatesRoutes)
  .use(generateRoutes)
  .use(jobsRoutes)
  .use(spreadsheetsRoutes)
  .use(schedulesRoutes)
  .use(deliveriesRoutes)
  .use(connectorsRoutes)
  .use(listingRoutes)
  .use(marketplaceRoutes)
  .use(marketplaceAdminRoutes)
  .use(jobDeliveriesRoutes)
  .use(publicDeliveryRoutes)
  .use(creditsRoutes)
  .use(creditsAdminRoutes)
  .use(catalogueRoutes)
  .use(billingRoutes)
  .use(auditRoutes)
  .use(webhooksRoutes)
  .use(apiKeysRoutes)
  .use(currentKeyRoutes)
  .use(assetsRoutes)
  .use(fontsRoutes)
  .use(designCheckRoutes)
  .use(regressionRoutes)
  .use(htmlRoutes)
  .use(pdfToolsRoutes)
  .use(importsRoutes)
  .use(bundlesRoutes)
  .use(embedsRoutes)
  .use(rumRoutes)
  .use(startersRoutes)
  .use(publicLinksRoutes)
  .use(publicFormsRoutes)
  .use(signingRoutes)
  .use(signingPublicRoutes)
  .use(adminRoutes)
  .use(invitesAdminRoutes)
  .use(feedbackRoutes)
  .use(feedbackAdminRoutes)
  .use(signUpRoutes)
  .use(analyticsRoutes)
  .use(assistantRoutes)
  .use(commentsRoutes)
  .use(suggestionsRoutes)
  .use(approvalsRoutes)
  .use(archiveRoutes)
  .use(liveSocket);

// The type the frontend imports for a typed client.
export type App = typeof app;
