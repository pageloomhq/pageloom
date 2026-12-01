/// <reference lib="dom" />
// Runs in Chromium: renders the same documents as Bun and returns their digests.
import { digests } from './identity-doc';
import { FONT_FILES } from './spike-scripts-doc';

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer());

export async function run(): Promise<Record<string, string>> {
  const resources = {
    fonts: await Promise.all(FONT_FILES.map((file) => bytes(`/fonts/${file}`))),
    subsetter: await bytes('/harfbuzz-subset.wasm'),
    taffy: await bytes('/taffy.wasm'),
  };
  return digests(resources, await (await get('/slice.json')).json());
}

Object.assign(window, { pageloomDigests: run });
