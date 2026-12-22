// The studio's build (build item 4.1). The engine runs in a module worker; HarfBuzz finds its WebAssembly
// beside itself, so it is left out of dependency pre-bundling. Fonts come from assets/fonts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { STUDIO_FONTS } from './src/engine/fonts.ts';

const root = join(import.meta.dirname, '../..');
const api = process.env.PAGELOOM_API_URL ?? 'http://localhost:3000';
// Objects, not plain addresses: Vite rewrites Host for those, and the api then refuses signed-in
// auth requests (sign out, workspace changes) as cross-site.
const proxy = {
  '/v1': { target: api, ws: true },
  '/api/auth': { target: api },
  '/docs': { target: api },
};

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

/** Spell check dictionaries by language (adr/0197), served at /dictionaries/<lang>.{aff,dic,license}. */
const DICTIONARIES: Record<string, string> = {
  en: 'dictionary-en',
  'en-GB': 'dictionary-en-gb',
  pt: 'dictionary-pt',
};
/** Kept in apps/web/dictionaries, with no npm package (adr/0229): word lists gzipped. */
const OWN_DICTIONARIES = ['hi', 'ar'];

function studioDictionaries(): Plugin {
  const require = createRequire(import.meta.url);
  const packaged = Object.entries(DICTIONARIES).flatMap(([language, name]) => {
    const folder = dirname(require.resolve(name));
    return [
      ['aff', 'index.aff'],
      ['dic', 'index.dic'],
      ['license', 'license'],
    ].map(([kind, file]) => ({
      url: `dictionaries/${language}.${kind}`,
      read: () => readFileSync(join(folder, file as string)),
    }));
  });
  const own = OWN_DICTIONARIES.flatMap((language) => {
    const at = (file: string) => join(import.meta.dirname, 'dictionaries', `${language}.${file}`);
    return [
      { url: `dictionaries/${language}.aff`, read: () => readFileSync(at('aff')) },
      { url: `dictionaries/${language}.dic`, read: () => gunzipSync(readFileSync(at('dic.gz'))) },
      { url: `dictionaries/${language}.license`, read: () => readFileSync(at('license')) },
    ];
  });
  const files = [...packaged, ...own];
  return {
    name: 'pageloom-studio-dictionaries',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = files.find((f) => request.url === `/${f.url}`);
        if (!file) return next();
        response.setHeader('content-type', 'text/plain; charset=utf-8');
        response.end(file.read());
      });
    },
    generateBundle() {
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: file.url, source: file.read() });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), studioFonts(), studioDictionaries()],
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
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
});
