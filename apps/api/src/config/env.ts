import { defineEnv, t } from 'temenos';

// Read and checked when the app starts: a missing or wrong value stops it with a message that names the variable.
export const env = defineEnv({
  PORT: t.Numeric({ default: 3000 }),
  /** The api connects as a role that does not own the tables, so row-level security applies (adr/0133). */
  DATABASE_URL: t.String({ secret: true }),
  BETTER_AUTH_SECRET: t.String({ minLength: 32, secret: true }),
  BETTER_AUTH_URL: t.String({ default: 'http://localhost:3000' }),
  /** Pages one direct generation may have; longer documents go through a job (adr/0135). */
  GENERATE_MAX_PAGES: t.Numeric({ default: 1000, minimum: 1 }),
});
