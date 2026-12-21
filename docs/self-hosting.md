# Self-hosting Pageloom

Build item 5.12 (adr/0190 licences, adr/0191 images and charts). Pageloom runs as three
containers: the studio (`pageloom/web`), the api and the worker (both `pageloom/api`). PostgreSQL
and Redis come with Compose; on Kubernetes they are yours. No browser is installed anywhere.

> Not ready for production yet. With `NODE_ENV=production` the api refuses the mock mail, AI and
> payment providers, and no real ones are installed. Try it with `PAGELOOM_NODE_ENV=development`.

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

## Single sign-on

Business and Enterprise licences include SSO (adr/0195): owners and admins add an OIDC identity
provider under Single sign-on. An identity provider on a private network must be listed in
`SSO_TRUSTED_ORIGINS` (comma-separated origins, such as `https://idp.corp.internal`); public ones
need nothing. The provider's settings are encrypted with `ENCRYPTION_KEY`: keep old keys in
`ENCRYPTION_KEYS_PREVIOUS` when you rotate it.

## Licence

Put the licence text in `LICENCE` (or mount it and set `LICENCE_FILE`) and restart. Staff see its
state at `GET /v1/admin/licence`; `GET /v1/admin/usage-report?month=YYYY-MM` gives the counts to
send us each month. 30 days after a licence ends, templates turn read-only; generation goes on.

## Known gaps

- Every request reaches the api through the studio's proxy, so the per-address rate limit counts
  everyone as one address. Raise `RATE_LIMIT_PER_MINUTE` until trusted proxy headers are set up.
- No private registry or per-customer pull tokens yet; images are built from source.
