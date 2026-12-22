import { defineEnv, t } from 'temenos';

// Read and checked when the app starts: a missing or wrong value stops it with a message that names the variable.
export const env = defineEnv({
  PORT: t.Numeric({ default: 3000 }),
  /** The api connects as a role that does not own the tables, so row-level security applies (adr/0133). */
  DATABASE_URL: t.String({ secret: true }),
  BETTER_AUTH_SECRET: t.String({ minLength: 32, secret: true }),
  BETTER_AUTH_URL: t.String({ default: 'http://localhost:3000' }),
  /**
   * `invite`: an account is only made with a beta invite's link, for the address it was sent to
   * (adr/0234). `open`: anyone may sign up.
   */
  SIGN_UP: t.Union([t.Literal('open'), t.Literal('invite')], { default: 'open' }),
  /** Redis for the render queue (BullMQ). Without it, jobs run in this process from memory: tests only. */
  REDIS_URL: t.Optional(t.String({ secret: true })),
  /** The bucket for job inputs and finished files; without it, files go to local disk (`STORAGE_DIR`). */
  S3_BUCKET: t.Optional(t.String()),
  /** An S3-compatible server, such as the SeaweedFS of docker/compose.yml. */
  S3_ENDPOINT: t.Optional(t.String()),
  S3_REGION: t.String({ default: 'us-east-1' }),
  /**
   * false: the api only adds jobs and the worker (`bun run worker`) runs them, as in production.
   * true (one process, local runs and tests): the api runs them too (adr/0136).
   */
  RUN_JOBS: t.Boolean({ default: true }),
  /** The worker's port for `/health`, `/ready` and `/metrics`. */
  WORKER_PORT: t.Numeric({ default: 3001 }),
  /** Render threads per process for jobs; more throughput comes from more worker processes (adr/0136). */
  RENDER_THREADS: t.Numeric({ default: 1, minimum: 1, maximum: 64 }),
  /** Time one record of a job may take before its thread is stopped. */
  RENDER_TIMEOUT_MS: t.Numeric({ default: 60_000, minimum: 1_000 }),
  /** Requests per minute from one address (temenos default 300); the tests, all from one address, raise it. */
  RATE_LIMIT_PER_MINUTE: t.Numeric({ default: 300, minimum: 1 }),
  /**
   * Sign-in, sign-up, password and code requests per minute from one address (temenos default 10; an
   * account has its own limit of 5 in 10 minutes besides). The tests, all from one address, raise it.
   */
  AUTH_RATE_LIMIT_PER_MINUTE: t.Numeric({ default: 10, minimum: 1 }),
  /**
   * Proxies in front of the api that append the client's address to X-Forwarded-For (adr/0198).
   * 0 (the default) ignores the header, since clients can type it; the self-hosted studio server is
   * one proxy, and an ingress or load balancer in front of it is another. Never more than there are.
   */
  TRUST_PROXY: t.Numeric({ default: 0, minimum: 0, maximum: 10 }),
  /** Credits every new workspace starts with, until payments exist (adr/0138). */
  STARTING_CREDITS: t.Numeric({ default: 100, minimum: 0 }),
  /**
   * Waits between webhook attempts, in seconds, comma-separated: about 3 days in all, then the
   * endpoint is paused (adr/0140). Tests shorten it.
   */
  WEBHOOK_RETRY_SECONDS: t.String({ default: '60,300,1800,7200,21600,43200,86400,86400' }),
  /** Lets webhooks reach http and private addresses: local development and tests only. */
  WEBHOOK_ALLOW_PRIVATE: t.Boolean({ default: false }),
  /** Lets image imports reach http and private addresses: local development and tests only. */
  ASSET_ALLOW_PRIVATE: t.Boolean({ default: false }),
  /** Where Airtable data connectors read (adr/0223); tests point it at a local stand-in. */
  AIRTABLE_API_ORIGIN: t.String({ default: 'https://api.airtable.com' }),
  /** Where Google Sheets data connectors export a tab as CSV (adr/0223); tests use a stand-in. */
  GOOGLE_SHEETS_ORIGIN: t.String({ default: 'https://docs.google.com' }),
  /**
   * The Google Fonts Developer API key for the font library (adr/0144). Without it the library
   * answers 503 `FONT_LIBRARY_UNAVAILABLE`; uploads and fonts already copied still work.
   */
  GOOGLE_FONTS_API_KEY: t.Optional(t.String({ secret: true })),
  /** The catalog address; tests point it at a local server. */
  GOOGLE_FONTS_API_URL: t.String({ default: 'https://www.googleapis.com/webfonts/v1/webfonts' }),
  /** Hosts font files may be copied from, comma-separated. */
  GOOGLE_FONTS_FILE_HOSTS: t.String({ default: 'fonts.gstatic.com' }),
  /** Pages one direct generation may have; longer documents go through a job (adr/0135). */
  /**
   * The payments provider (adr/0167). Only `mock` until payments go live (Akhil's rule: mocked until
   * the product is complete); `@temenosjs/stripe` and `@temenosjs/razorpay` replace it then.
   */
  PAYMENTS: t.Union([t.Literal('mock')], { default: 'mock' }),
  /**
   * Identity provider origins on private networks that SSO may reach (adr/0195), comma-separated.
   * Public IdPs need nothing here; self-hosted installs list an internal IdP.
   */
  SSO_TRUSTED_ORIGINS: t.String({ default: '' }),
  /** The studio's address, for the pages a payment returns to. */
  STUDIO_URL: t.String({ default: 'http://localhost:5173' }),
  /** Days a plan whose period ended unpaid is kept before the workspace moves to Free. */
  BILLING_GRACE_DAYS: t.Numeric({ default: 7, minimum: 0 }),
  GENERATE_MAX_PAGES: t.Numeric({ default: 1000, minimum: 1 }),
  /**
   * PDFs a public form link may make in a UTC day, and all of a workspace's links together: anyone
   * holding a link spends the workspace's credits, from as many addresses as they like.
   */
  PUBLIC_FORM_PDFS_PER_LINK_PER_DAY: t.Numeric({ default: 500, minimum: 1 }),
  PUBLIC_FORM_PDFS_PER_WORKSPACE_PER_DAY: t.Numeric({ default: 2000, minimum: 1 }),
  /**
   * The mail provider (adr/0169). Only `mock` until mail goes live (mocked until the product is
   * complete); `@temenosjs/resend` or `@temenosjs/smtp` replace it then.
   */
  MAIL: t.Union([t.Literal('mock')], { default: 'mock' }),
  /** The sender of delivery mail; the workspace's name is shown before it. */
  MAIL_FROM: t.String({ default: 'documents@pageloom.localhost' }),
  /** Allows `http:` and private addresses for S3 delivery targets. Tests and local stores only. */
  DELIVERY_ALLOW_PRIVATE: t.Boolean({ default: false }),
  /**
   * The model behind the template assistant (adr/0171). Only `mock` until the product is complete;
   * `@temenosjs/anthropic` replaces it then.
   */
  AI: t.Union([t.Literal('mock')], { default: 'mock' }),
  /**
   * `cloud`: plans come from billing. `self-hosted`: every workspace has the plan of the signed
   * licence in `LICENCE`, checked offline at start (adr/0190); without one, Free.
   */
  DEPLOYMENT_MODE: t.Union([t.Literal('cloud'), t.Literal('self-hosted')], { default: 'cloud' }),
  /**
   * The licence text (`pageloom-licence-1....`), or a mounted file through `LICENCE_FILE` with
   * `LICENCE` unset. Restart after replacing it.
   */
  LICENCE: t.Optional(t.String()),
});
