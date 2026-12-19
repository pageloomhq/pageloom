import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { differences } from './identity-doc';

const dir = mkdtempSync(join(tmpdir(), 'pageloom-generate-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const slice = join(import.meta.dir, '../tests/golden/slice');

async function generate(...args: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'generate.ts'), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ]);
  return { out, err, code };
}

test('writes the slice, the same in two processes, with a summary and trace', async () => {
  const runs = [];
  for (const name of ['a', 'b']) {
    const out = join(dir, `${name}.pdf`);
    const files = [join(slice, 'template.json'), join(slice, 'data.json'), out];
    // The file holds the time of generation, so it is given.
    const run = await generate(...files, '--json', '--trace', '--now', '2026-12-06T09:30:00Z');
    expect(run.err).toBe('');
    const summary = JSON.parse(run.out);
    expect((await Bun.file(out).bytes()).length).toBe(summary.bytes);
    runs.push(summary);
  }
  const [first, second] = runs;
  expect(first.pages).toBe(2);
  expect(first.sha256).toBe(second.sha256);
  expect(first.trace).toMatchObject([{ page: 1, block: 'lines', reason: 'overflow' }]);
}, 30_000);

test('puts a time the file holds where it was asked, and none that is not', async () => {
  const files = [join(slice, 'template.json'), join(slice, 'data.json'), join(dir, 'm.pdf')];
  await generate(
    ...files,
    '--title',
    'Sample',
    '--language',
    'en',
    '--now',
    '2026-12-06T09:30:00Z',
  );
  const pdf = new TextDecoder('latin1').decode(await Bun.file(join(dir, 'm.pdf')).bytes());
  expect(pdf).toContain('/CreationDate (D:20261206093000Z)');
  expect(pdf).toContain('/Lang <FEFF0065006E>');
  expect(pdf).toContain('/DisplayDocTitle true');
}, 30_000);

test('reports what it used in place of what was asked for', async () => {
  const template = await Bun.file(join(slice, 'template.json')).json();
  // No light face is bundled.
  template.styles.title.weight = 300;
  const changed = join(dir, 'light.json');
  await Bun.write(changed, JSON.stringify(template));
  const files = [changed, join(slice, 'data.json'), join(dir, 'e.pdf')];
  const summary = JSON.parse((await generate(...files, '--json')).out);
  expect(summary.warnings).toMatchObject([
    { code: 'resource.face_substituted', path: 'NotoSans-Regular.ttf' },
  ]);
  const plain = await generate(...files);
  expect(plain.out).toContain('warning resource.face_substituted');
}, 30_000);

test('says on which side of a block a page ended', async () => {
  const template = await Bun.file(join(slice, 'template.json')).json();
  template.sections[0].body[0].breakAfter = 'page';
  const changed = join(dir, 'after.json');
  await Bun.write(changed, JSON.stringify(template));
  const run = await generate(changed, join(slice, 'data.json'), join(dir, 'd.pdf'), '--trace');
  expect(run.out).toContain('page 1 ends after title: break-after');
}, 30_000);

test('fails with the error code, and refuses a wrong call', async () => {
  const data = join(dir, 'empty.json');
  await Bun.write(data, '{}');
  const out = join(dir, 'c.pdf');
  const missing = await generate(join(slice, 'template.json'), data, out);
  expect(missing.code).toBe(1);
  expect(missing.err).toContain('data.required');
  expect(await Bun.file(out).exists()).toBe(false);
  expect((await generate(data)).code).toBe(1);
  expect((await generate(data, data, join(dir, 'template.json'))).err).toContain('.pdf');
}, 30_000);

test('finds digests that differ or are missing', () => {
  expect(differences({ a: '1', b: '2' }, { a: '1', b: '2' })).toEqual([]);
  expect(differences({ a: '1', b: '2' }, { a: '1', b: '3', c: '4' })).toEqual(['b', 'c']);
});
