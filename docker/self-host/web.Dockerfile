# The Pageloom studio for self-hosting (build item 5.12b, adr/0191): the built studio served by a
# small Bun server that passes /v1, /api and /docs on to the api (`API_URL`), so the studio and the
# api share one origin and the session cookie works.
# Build from the repository root:  docker build -f docker/self-host/web.Dockerfile -t pageloom/web .
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS build
WORKDIR /app
COPY . .
# Behind a proxy that re-signs TLS, pass its CA: --secret id=ca,src=ca.crt
RUN --mount=type=secret,id=ca,required=false \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  bun install --frozen-lockfile --ignore-scripts && bun run --cwd apps/web build

FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645
WORKDIR /app
COPY --from=build /app/apps/web/dist ./dist
COPY docker/self-host/web-server.ts ./web-server.ts
ENV PORT=8080 API_URL=http://api:3000
USER bun
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 8080) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", "web-server.ts"]
