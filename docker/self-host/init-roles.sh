#!/bin/sh
# Makes the role the api and worker connect as (adr/0133): it does not own the tables, so row-level
# security applies to it. Runs once, when the database volume is new.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$PAGELOOM_APP_PASSWORD" <<'SQL'
CREATE ROLE pageloom_app LOGIN PASSWORD :'app_password';
SQL
