// bun run generate <template.json> <data.json> <out.pdf> [--json] [--trace] [--png] [--now <time>]
//   [--title <text>] [--author <text>] [--language <tag>] [--attach <file>]...
// `now` runs show the time given, such as 2026-01-05T09:30:00Z, or else the time of the command.
// Fonts are those in assets/fonts/manifest.json. Images are those of the `assets` folder beside the
// template, each named by its asset ID: `assets/logo.png` is the asset `logo`.
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { RenderError } from '../packages/engine/src/index';
import { encodePng } from '../packages/testing/src/image';
import { rasterizePdf } from '../packages/testing/src/raster';
import { allFontOptions } from './all-fonts';
import { readAssets, readPdfs } from './assets';
import { renderDocument } from './slice-doc';
import { sha256Hex } from './spike-scripts-doc';

const USAGE =
  'usage: bun run generate <template.json> <data.json> <out.pdf> [--json] [--trace] [--png] [--now <time>] [--title <text>] [--author <text>] [--language <tag>] [--attach <file>]...';

// The PNGs are twice the page's size in points.
const PNG_SCALE = 2;

async function readJson(path: string) {
  try {
    return await Bun.file(resolve(path)).json();
  } catch (cause) {
    throw new Error(`cannot read ${path} as JSON: ${(cause as Error).message}`);
  }
}

async function main(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      trace: { type: 'boolean' },
      png: { type: 'boolean' },
      now: { type: 'string' },
      title: { type: 'string' },
      author: { type: 'string' },
      language: { type: 'string' },
      attach: { type: 'string', multiple: true },
    },
  });
  const [template, data, out, ...more] = positionals;
  if (!template || !data || !out || more.length > 0) {
    console.error(USAGE);
    return 1;
  }
  if (!out.endsWith('.pdf')) {
    console.error(`the output must be a .pdf file: ${out}`);
    return 1;
  }
  const now = values.now === undefined ? new Date() : new Date(values.now);
  if (Number.isNaN(now.getTime())) {
    console.error(`not a time: ${values.now}`);
    return 1;
  }
  const input = [await readJson(template), await readJson(data)] as const;
  const images = await readAssets(dirname(resolve(template)));
  const pdfs = await readPdfs(dirname(resolve(template)));
  const { title, author, language } = values;
  const metadata = {
    ...(title !== undefined && { title }),
    ...(author !== undefined && { author }),
    ...(language !== undefined && { language }),
  };
  // Each file as it is, under its own name and the type its extension says.
  const attachments = await Promise.all(
    (values.attach ?? []).map(async (path) => {
      const file = Bun.file(resolve(path));
      const mime = file.type.split(';')[0] || 'application/octet-stream';
      return { name: basename(path), mime, data: await file.bytes() };
    }),
  );
  const options = { ...(await allFontOptions(images, pdfs)), now, metadata, attachments };
  const start = performance.now();
  const result = await renderDocument(options, ...input);
  const ms = Math.round(performance.now() - start);
  await Bun.write(resolve(out), result.pdf);

  const files = [out];
  if (values.png) {
    for (const [i, page] of rasterizePdf(result.pdf, PNG_SCALE).entries()) {
      const path = out.replace(/\.pdf$/, `-${i + 1}.png`);
      await Bun.write(resolve(path), encodePng(page));
      files.push(path);
    }
  }
  const trace = result.trace.map(({ page, boxId, reason, at }) => ({
    page: page + 1,
    block: boxId,
    reason,
    ...(at && { at: Math.round(at.at * 100) / 100 }),
  }));
  if (values.json) {
    const summary = {
      pages: result.pages.length,
      ms,
      bytes: result.pdf.length,
      sha256: await sha256Hex(result.pdf),
      files,
      warnings: result.warnings,
      ...(values.trace && { trace }),
    };
    console.log(JSON.stringify(summary));
    return 0;
  }
  console.log(`wrote ${files.join(', ')} (${result.pages.length} pages, ${ms} ms)`);
  for (const { code, message, path } of result.warnings) {
    console.log(`warning ${code}: ${message} (${path})`);
  }
  if (values.trace) {
    for (const { page, block, reason, at } of trace) {
      // A `break-after` decision names the block the break follows.
      const side = reason === 'break-after' ? 'after' : 'before';
      const where = at === undefined ? `${side} ${block}` : `in ${block} at ${at} pt`;
      console.log(`page ${page} ends ${where}: ${reason}`);
    }
    if (trace.length === 0) console.log('no page was broken');
  }
  return 0;
}

const run = async (args: string[]) => {
  try {
    return await main(args);
  } catch (error) {
    if (error instanceof RenderError) {
      for (const { code, message, path } of error.errors) {
        console.error(`${code}: ${message}${path ? ` (${path})` : ''}`);
      }
    } else console.error((error as Error).message);
    return 1;
  }
};

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
