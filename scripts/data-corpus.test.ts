// Realistic templates and payloads, with the text each must show and payloads that must fail
// (tests/corpus/README.md). The expected text and amounts were worked out by hand.
import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { JsonValue } from '../packages/core/src/index';
import type { LayoutBox } from '../packages/engine/src/contracts/layout';
import { layoutDocument } from '../packages/engine/src/index';
import { allFontOptions } from './all-fonts';

interface Failure {
  /** Values put over the payload's own. */
  change?: Record<string, JsonValue>;
  /** A value taken out of the payload. */
  remove?: string;
  /** The error expected; null where the change must still render. */
  code: string | null;
  path?: string;
}

/** How the run starting with `text` must be set. */
interface Styled {
  text: string;
  size: number;
  color: [number, number, number];
}

const directory = join(import.meta.dir, '../tests/corpus/data');
const options = await allFontOptions();

/** The text of a box and those inside it, line by line. Spaces of any kind are read as spaces. */
const linesOf = (box: LayoutBox): string[] => [
  ...(box.lines ?? []).map((line) =>
    line.runs
      .map((run) => run.text)
      .join('')
      .replaceAll('\u00a0', ' ')
      .replaceAll('\u202f', ' '),
  ),
  ...box.children.flatMap(linesOf),
];

describe.each(readdirSync(directory).sort())('data corpus: %s', (name) => {
  const read = (file: string) => Bun.file(join(directory, name, `${file}.json`)).json();
  const render = async (data: JsonValue) => {
    const { pages } = await layoutDocument(await read('template'), data, options);
    return pages.map((page) => page.content.flatMap((fragment) => linesOf(fragment.box)));
  };

  test('shows the expected text', async () => {
    expect(await render(await read('data'))).toEqual(await read('expected'));
  });

  // The text alone would not show a style that stopped applying.
  test('sets the lines named in `styles.json` in their sizes and colours', async () => {
    const file = Bun.file(join(directory, name, 'styles.json'));
    if (!(await file.exists())) return;
    const { displayLists } = await layoutDocument(
      await read('template'),
      await read('data'),
      options,
    );
    const runs = displayLists.flatMap((list) =>
      list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : [])),
    );
    for (const { text, size, color } of (await file.json()) as Styled[]) {
      const run = runs.find((candidate) => candidate.text.startsWith(text));
      expect({ text, size: run?.size, color: run?.color }).toEqual({
        text,
        size,
        color: { kind: 'solid' as const, color },
      });
    }
  });

  test('fails as expected on payloads that are wrong', async () => {
    for (const { change, remove, code, path } of (await read('errors')) as Failure[]) {
      const data = { ...(await read('data')), ...change };
      if (remove) delete data[remove];
      const found = await render(data).then(
        () => null,
        (error) => error.errors?.[0] ?? error,
      );
      // No error means it rendered: a crash without a code must not pass for that.
      if (code === null) expect(found).toBeNull();
      else expect(found?.code).toBe(code);
      if (path) expect(found?.path).toBe(path);
    }
  });
});
