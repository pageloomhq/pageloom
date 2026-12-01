/// <reference lib="dom" />
// Items 0.7 and 0.8: builds the sample pages in a browser and compares their bytes with Bun's.
import { buildLayoutPdf } from './spike-layout-doc';
import { buildScriptsPdf, FONT_FILES, sha256Hex } from './spike-scripts-doc';

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer());

function show(id: string, text: string): void {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

try {
  const resources = {
    fonts: await Promise.all(FONT_FILES.map((file) => bytes(`/fonts/${file}`))),
    subsetter: await bytes('/harfbuzz-subset.wasm'),
    taffy: await bytes('/taffy.wasm'),
  };
  const expected: Record<string, string> = await (await get('/expected')).json();
  const samples = { scripts: buildScriptsPdf, layout: buildLayoutPdf };

  let identical = true;
  for (const [name, build] of Object.entries(samples)) {
    const pdf = await build(resources);
    const hash = await sha256Hex(pdf);
    identical &&= hash === expected[name];
    show(`${name}-browser`, hash);
    show(`${name}-bun`, expected[name] ?? '');

    const link = document.getElementById(`${name}-download`) as HTMLAnchorElement;
    link.href = URL.createObjectURL(new Blob([pdf.slice()], { type: 'application/pdf' }));
    link.hidden = false;
  }
  show('result', identical ? 'IDENTICAL' : 'DIFFERENT');
} catch (error) {
  show('result', `FAILED: ${error}`);
}
