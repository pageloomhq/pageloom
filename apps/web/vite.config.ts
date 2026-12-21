// The studio's build (build item 4.1). The engine runs in a module worker; HarfBuzz finds its WebAssembly
// beside itself, so it is left out of dependency pre-bundling. Fonts come from assets/fonts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { STUDIO_FONTS } from './src/engine/fonts.ts';

const root = join(import.meta.dirname, '../..');
const api = process.env.PAGELOOM_API_URL ?? 'http://localhost:3000';

/** Serves the preview's fonts at /fonts/<file> in development and writes them into the build. */
function studioFonts(): Plugin {
  const read = (file: string) => readFileSync(join(root, 'assets/fonts', file));
  return {
    name: 'pageloom-studio-fonts',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = request.url?.startsWith('/fonts/') ? request.url.slice(7) : undefined;
        if (!file || !STUDIO_FONTS.includes(file)) return next();
        response.setHeader('content-type', 'font/ttf');
        response.end(read(file));
      });
    },
    generateBundle() {
      for (const file of STUDIO_FONTS) {
        this.emitFile({ type: 'asset', fileName: `fonts/${file}`, source: read(file) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), studioFonts()],
  define: {
    __RELEASE__: JSON.stringify(process.env.PAGELOOM_RELEASE ?? 'dev'),
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['harfbuzzjs'] },
  build: {
    target: 'es2023',
    sourcemap: true,
    rolldownOptions: {
      output: {
        // re2js (user patterns, adr/0166) is its own chunk rather than part of a shared route chunk.
        advancedChunks: { groups: [{ name: 're2js', test: /node_modules[\\/]re2js[\\/]/ }] },
      },
    },
  },
  server: {
    port: 5173,
    // Same origin as the studio, so Better Auth's session cookie works as it will in production.
    // `ws`: live editing sockets (adr/0196) too.
    proxy: { '/v1': { target: api, ws: true }, '/api/auth': api, '/docs': api },
  },
  preview: {
    port: 4173,
    proxy: { '/v1': { target: api, ws: true }, '/api/auth': api, '/docs': api },
  },
});
