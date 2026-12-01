/// <reference lib="dom" />
// Item 0.7 spike: builds the same page in a browser and compares its bytes with Bun's.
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
  const pdf = await buildScriptsPdf({
    fonts: await Promise.all(FONT_FILES.map((file) => bytes(`/fonts/${file}`))),
    subsetter: await bytes('/harfbuzz-subset.wasm'),
  });
  const hash = await sha256Hex(pdf);
  const expected = await (await get('/expected')).text();
  show('browser', hash);
  show('bun', expected);
  show('result', hash === expected ? 'IDENTICAL' : 'DIFFERENT');

  const link = document.getElementById('download') as HTMLAnchorElement;
  link.href = URL.createObjectURL(new Blob([pdf.slice()], { type: 'application/pdf' }));
  link.hidden = false;
} catch (error) {
  show('result', `FAILED: ${error}`);
}
