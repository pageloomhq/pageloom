# The Pageloom print server (adr/0111): @pageloom/print over HTTP, no browser.
# Build from the bundled package:  bun run scripts/build-print.ts
#                                  docker build -f docker/print-server/Dockerfile -t pageloom/print-server dist/print
# Run:  docker run -p 3000:3000 -e PAGELOOM_PRINT_TOKEN=... pageloom/print-server
# Node 22.23.1 (July 2026), pinned by digest.
FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY . .

ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "cli.js", "serve", "--host", "0.0.0.0"]
