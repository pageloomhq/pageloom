import { describe, expect, test } from 'bun:test';
import { loadFont } from '../packages/engine/src/text/shape';
import { createPdfWriter } from '../packages/pdf/src/index';
import { MANIFEST } from './fonts';
import { renderScripts } from './scripts-doc';
import { fontPath, wasmPath } from './spike-scripts';
import { sha256Hex } from './spike-scripts-doc';

const subsetter = await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes();

/** What a font file says of itself, from its `name` and `OS/2` tables. */
function describing(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const table = (tag: string) => {
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16;
      const found = String.fromCharCode(...data.subarray(record, record + 4));
      if (found === tag) return view.getUint32(record + 8);
    }
    throw new Error(`no ${tag} table`);
  };
  const name = table('name');
  const strings = name + view.getUint16(name + 4);
  /** The Windows English string of a name ID. */
  const text = (id: number) => {
    for (let i = 0; i < view.getUint16(name + 2); i++) {
      const record = name + 6 + i * 12;
      const [platform, language, found] = [0, 4, 6].map((at) => view.getUint16(record + at));
      if (platform !== 3 || language !== 0x409 || found !== id) continue;
      const at = strings + view.getUint16(record + 10);
      const bytes = data.subarray(at, at + view.getUint16(record + 8));
      return new TextDecoder('utf-16be').decode(bytes);
    }
    return undefined;
  };
  const os2 = table('OS/2');
  return {
    // The typographic family, where the legacy one would include the style.
    family: text(16) ?? text(1),
    version: text(5),
    weight: view.getUint16(os2 + 4),
    style: view.getUint16(os2 + 62) & 1 ? 'italic' : 'normal',
  };
}

test('the manifest lists every font file, once', () => {
  const files = [...new Bun.Glob('*.ttf').scanSync(fontPath(''))].sort();
  expect(MANIFEST.map((entry) => entry.file).sort()).toEqual(files);
});

describe.each(MANIFEST.map((entry) => [entry.file, entry] as const))('%s', (file, entry) => {
  test('is the listed file, with its licence', async () => {
    expect(await sha256Hex(await Bun.file(fontPath(file)).bytes())).toBe(entry.sha256);
    expect(entry.license).toBe(file.replace('-Regular.ttf', '-OFL.txt'));
    const license = await Bun.file(fontPath(entry.license)).text();
    expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(entry.source).toStartWith('https://github.com/notofonts/');
  });

  test('is what the manifest says it is', async () => {
    const found = describing(await Bun.file(fontPath(file)).bytes());
    expect(found).toMatchObject({
      family: entry.family,
      weight: entry.weight,
      style: entry.style,
    });
    const [release, version] = entry.release.split('-v');
    expect(release).toBe(file.replace('-Regular.ttf', ''));
    expect(found.version).toStartWith(`Version ${version}`);
  });

  test('can be parsed, subset and embedded', async () => {
    const data = await Bun.file(fontPath(file)).bytes();
    const font = loadFont({ id: file, data });
    // A glyph with an outline.
    let glyph = 1;
    while (glyph < font.glyphCount && !font.font.glyphExtents(glyph)?.width) glyph++;
    expect(glyph).toBeLessThan(font.glyphCount);
    const run = {
      fontId: file,
      size: 10,
      color: { kind: 'solid' as const, color: [0, 0, 0] as [number, number, number] },
      text: 'a',
      glyphs: Uint16Array.of(glyph),
      x: Float32Array.of(0),
      y: Float32Array.of(10),
      clusters: Uint32Array.of(0),
      direction: 'ltr' as const,
      script: 'Zyyy',
    };
    let written = '';
    const writer = createPdfWriter(
      (chunk) => {
        written += new TextDecoder('latin1').decode(chunk);
      },
      { fonts: [{ id: file, data }], subsetter },
    );
    await writer.addPage({
      pageSize: { width: 20, height: 20 },
      commands: [{ op: 'text', run }],
      resources: { fonts: [file], images: [] },
    });
    await writer.finish();
    expect(written).toContain('/FontFile2');
  });
});

test('sets every script in one document, each in a font for it', async () => {
  const { displayLists, warnings } = await renderScripts();
  expect(warnings).toEqual([]);
  const runs = displayLists.flatMap((list) =>
    list.commands.flatMap((command) => (command.op === 'text' ? [command.run] : [])),
  );
  const used = new Set(runs.map((run) => run.fontId));
  for (const { file } of MANIFEST) expect(used).toContain(file);
  for (const run of runs) expect(run.glyphs).not.toContain(0);
}, 30_000);
