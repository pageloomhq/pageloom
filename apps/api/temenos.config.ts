import { defineProjectConfig } from 'temenos/cli';

export default defineProjectConfig({
  validation: 'typebox',
  // The tables and migrations live in @pageloom/db, which the worker shares (adr/0133).
  database: '../../packages/db',
});
