-- Development only. The api and worker connect as pageloom_app, which does not own the tables and
-- has no BYPASSRLS, so row-level security applies to it (adr/0133). Migrations run as pageloom:
--   DATABASE_URL=postgres://pageloom:pageloom@localhost:5432/pageloom PAGELOOM_APP_ROLE=pageloom_app \
--     bun run --cwd packages/db migrate
CREATE ROLE pageloom_app LOGIN PASSWORD 'pageloom_app';
