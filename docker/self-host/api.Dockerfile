# Pageloom api and worker for self-hosting (build item 5.12b, adr/0191). One image, two commands:
#   api:    bun apps/api/src/main.ts      (default)
#   worker: bun apps/api/src/worker.ts
# Build from the repository root:  docker build -f docker/self-host/api.Dockerfile -t pageloom/api .
# Bun 1.5.0, as in package.json, pinned by digest.
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645

WORKDIR /app
COPY . .
# Install scripts stay off: nothing in the api needs one.
# Behind a proxy that re-signs TLS, pass its CA: --secret id=ca,src=ca.crt
RUN --mount=type=secret,id=ca,required=false \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  bun install --frozen-lockfile --ignore-scripts --production && rm -rf /root/.bun/install/cache

# Local file storage (STORAGE_DIR) when no bucket is set; a volume mounted here keeps this owner.
RUN mkdir -p /data/files && chown bun:bun /data/files
ENV NODE_ENV=production PORT=3000 RUN_JOBS=false DEPLOYMENT_MODE=self-hosted
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", "apps/api/src/main.ts"]
