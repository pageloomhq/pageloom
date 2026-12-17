import { defineConfig } from 'drizzle-kit';

// `bun run generate` writes a migration from the schema; apply with `bun run migrate` as the table owner.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/index.ts',
  out: './migrations',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
