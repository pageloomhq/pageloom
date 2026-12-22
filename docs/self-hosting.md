# Self-hosting Pageloom

Build item 5.12 (adr/0190 licences, adr/0191 images and charts). Pageloom runs as three
containers: the studio (`pageloom/web`), the api and the worker (both `pageloom/api`). PostgreSQL
and Redis come with Compose; on Kubernetes they are yours. No browser is installed anywhere.

> Not ready for production yet. With `NODE_ENV=production` the api refuses the mock mail, AI and
> payment providers, and no real ones are installed. Try it with `PAGELOOM_NODE_ENV=development`.

## Before you start

- A Linux host with Docker Engine 24 or later and the Compose plugin, or a Kubernetes cluster with
  Helm 3. For a team, start with 4 CPU cores, 8 GB of memory and 50 GB of disk, and measure with
  your own templates.
- A host name and TLS in front of the studio (a load balancer, Caddy, nginx or your Ingress). The
  studio and the API share that one address.
- A licence, if you have one (`pageloom-licence-1....`). Without one every workspace is on the Free
  plan: test keys only.
- `openssl` to make the secrets below.

## Install with Docker Compose, step by step

1. Get the source and build the two images (see [Images](#images)).
2. Make the settings file and fill in every value:

   ```bash
   cp docker/self-host/.env.example docker/self-host/.env
   openssl rand -base64 48   # POSTGRES_PASSWORD, PAGELOOM_APP_PASSWORD, BETTER_AUTH_SECRET
   openssl rand -base64 32   # ENCRYPTION_KEY, STORAGE_SECRET
   ```

   `PUBLIC_URL` is the address people open, such as `https://pdf.example.com`. Keep the file
   out of version control and back up `ENCRYPTION_KEY`: without it, stored job records and
   delivery secrets cannot be read.
3. Start it:

   ```bash
   docker compose -f docker/self-host/compose.yml --env-file docker/self-host/.env up -d
   docker compose -f docker/self-host/compose.yml ps    # migrate exits 0; the rest are healthy
   ```

4. Put your TLS proxy in front of the `web` container's port and open `PUBLIC_URL`.
5. Sign up and make a workspace. To make yourself staff (the admin pages,
   licence and usage report), run once:

   ```bash
   docker compose -f docker/self-host/compose.yml exec postgres \
     psql -U pageloom -d pageloom -c "UPDATE \"user\" SET role = 'admin' WHERE email = 'you@example.com'"
   ```

6. Make a test API key in the studio and follow the
   [getting started guide](api/README.md) against your own `PUBLIC_URL`.

## Images

```bash
docker build -f docker/self-host/api.Dockerfile -t pageloom/api .
docker build -f docker/self-host/web.Dockerfile -t pageloom/web .
# Behind a proxy that re-signs TLS: add --secret id=ca,src=/path/to/ca.crt
```

The studio image serves the built studio and passes `/v1`, `/api` and `/docs` on to `API_URL`, so
the studio and the api share one origin (the session cookie and the cross-site check need that).

## Docker Compose

```bash
cp docker/self-host/.env.example docker/self-host/.env   # fill in every value
docker compose -f docker/self-host/compose.yml --env-file docker/self-host/.env up -d
```

Open `PUBLIC_URL`. `migrate` applies the migrations as the owner role before the api and worker
start. Files are kept in the `files` volume; back up the `postgres` and `files` volumes.

## Kubernetes (Helm)

```bash
kubectl create secret generic pageloom --from-env-file=pageloom.env
helm install pageloom deploy/helm/pageloom --set publicUrl=https://pdf.example.com \
  --set ingress.enabled=true --set ingress.host=pdf.example.com
```

The Secret holds `DATABASE_URL` (the `pageloom_app` role), `MIGRATE_DATABASE_URL` (the owner),
`REDIS_URL`, `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, `STORAGE_SECRET`, `LICENCE` and, with a bucket,
`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Create the `pageloom_app` role (login, no
`BYPASSRLS`) before installing; migrations run as a pre-install and pre-upgrade hook and grant it
access. Without `storage.s3.bucket`, every api and worker pod mounts one `ReadWriteMany` volume.
Redis must use `maxmemory-policy noeviction`.

## Client addresses behind proxies

Rate limits and the audit log use each client's address (adr/0198). The api reads it from
`X-Forwarded-For` only when `TRUST_PROXY` says how many proxies in front of it append that header;
at `0` (the api's own default) the header is ignored, because a client can type anything into it.
The studio server always appends the address it sees, so:

| Setup | Setting |
|---|---|
| Docker Compose, browsers reach `PAGELOOM_PORT` directly | `PAGELOOM_TRUST_PROXY=1` (the default) |
| Docker Compose behind Caddy, nginx or a load balancer that appends `X-Forwarded-For` | `PAGELOOM_TRUST_PROXY=2` |
| Helm without the chart's ingress | `trustProxy` empty (1) |
| Helm with `ingress.enabled=true` | `trustProxy` empty (2) |
| Helm with a cloud load balancer in front of the ingress | `--set trustProxy=3` |

Never set more than the real number of proxies: the extra entries come from the client, who could
then choose an address and dodge the rate limit. Too few is safe but makes everyone behind the
outer proxy share one limit. Keep the api itself unreachable except through the studio server
(Compose does not publish its port; the chart's api Service is cluster-internal).

Sign-in, sign-up, password and code requests are limited to 10 a minute per address and 5 in 10 minutes
per account (adr/0238). `AUTH_RATE_LIMIT_PER_MINUTE` on the api raises the first, for example for a large
office behind one address.

## Single sign-on

Business and Enterprise licences include SSO (adr/0195): owners and admins add an OIDC identity
provider under Single sign-on. An identity provider on a private network must be listed in
`SSO_TRUSTED_ORIGINS` (comma-separated origins, such as `https://idp.corp.internal`); public ones
need nothing. Requests to identity providers go through the same SSRF-safe fetcher as webhooks
(https only, public addresses only, no redirects), except for the origins listed there. The provider's settings are encrypted with `ENCRYPTION_KEY`: keep old keys in
`ENCRYPTION_KEYS_PREVIOUS` when you rotate it.

## Upgrading

1. Read the release notes for changes to settings.
2. Back up (below), then build or pull the new images.
3. `docker compose ... up -d` again. `migrate` runs first and the api and worker wait for it. On
   Kubernetes, `helm upgrade` runs migrations as a pre-upgrade hook.

Published template versions keep the engine profile they were published with, so documents do not
change when you upgrade.

## Backups and restore

Back up three things together: the `postgres` volume (or `pg_dump -Fc` of the `pageloom` database),
the `files` volume (or your bucket), and the `.env` file with `ENCRYPTION_KEY`. Redis holds only the
job queue and caches; queued jobs that were not started are lost if Redis is lost, finished ones are
not.

To restore, stop the stack, restore the database and the files, start it again with the same `.env`.
Test a restore before you rely on it.

## Licence

Put the licence text in `LICENCE` (or mount it and set `LICENCE_FILE`) and restart. Staff see its
state at `GET /v1/admin/licence`; `GET /v1/admin/usage-report?month=YYYY-MM` gives the counts to
send us each month. 30 days after a licence ends, templates turn read-only; generation goes on.

## Monitoring

The api and the worker serve Prometheus figures at `/metrics` (set `METRICS_TOKEN` and scrape with
it as a bearer token): requests, the database, job queues, and Pageloom's own pages, render times,
refusals, refunds and webhook deliveries. Load `ops/prometheus/pageloom-alerts.yml` and temenos's
rules (`node_modules/temenos/ops/prometheus/temenos-alerts.yml`); each alert links a runbook in
`docs/runbooks/`. Import `node_modules/temenos/ops/grafana/temenos.json` for a dashboard.

## Troubleshooting

- **`migrate` fails:** check `POSTGRES_PASSWORD` matches the one the database volume was made with;
  it is set only on first start.
- **Sign-in loops or "invalid origin":** `PUBLIC_URL` must be exactly the address in the browser,
  with the scheme and port.
- **Jobs stay queued:** the worker is not running or cannot reach Redis; check
  `docker compose ... logs worker`.
- **The api refuses to start in production:** mail, AI and payment providers are mocks until real
  ones are added; set `PAGELOOM_NODE_ENV=development` to try Pageloom.

## Known gaps

- No private registry or per-customer pull tokens yet; images are built from source.
