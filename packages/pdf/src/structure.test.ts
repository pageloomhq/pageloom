import { describe, expect, test } from 'bun:test';
import type { DisplayCommand, DisplayList } from '@pageloom/display-list';
import { createStructure, MOST_ELEMENTS, type PageTags, recordTags } from './structure';
import { concat, latin1, type PdfObject, readPdf } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

const subsetter = new Uint8Array();
const box = (x = 0): DisplayCommand => ({
  op: 'path',
  path: { segments: [['M', x, 0], ['L', x + 5, 0], ['L', x + 5, 5], ['Z']] },
  fill: { kind: 'solid', color: [0, 0, 0] },
});
const open = (role: string, alt?: string) =>
  ({ op: 'beginTag', role, ...(alt !== undefined && { alt }) }) as DisplayCommand;
const close: DisplayCommand = { op: 'endTag' };
const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 100 },
  commands,
  resources: { fonts: [], images: [] },
});

async function write(pages: DisplayList[], change: Partial<PdfResources> = {}) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
    fonts: [],
    subsetter,
    ...change,
  });
  for (const page of pages) await writer.addPage(page);
  await writer.finish();
  const bytes = concat(chunks);
  return { bytes, ...readPdf(bytes) };
}

/** The elements of the tree in a file, by object number, with the elements and content they hold. */
function treeOf(objects: Map<number, PdfObject>) {
  const entry = (id: number) => (objects.get(id) as PdfObject).dict;
  const find = (key: string) => [...objects].find(([, o]) => o.dict.includes(key));
  const root = find('/Type /StructTreeRoot');
  const number = (text: string) => Number(/(\d+) 0 R/.exec(text)?.[1]);
  const read = (id: number): unknown => {
    const dict = entry(id);
    const role = /\/S \/(\w+)/.exec(dict)?.[1];
    const kids = (/\/K \[([^\]]*)\]/.exec(dict)?.[1] ?? '').trim();
    const parts = kids === '' ? [] : kids.split(/ (?=\d+ 0 R)|(?<=R) /);
    const items = parts.flatMap((part) =>
      part
        .trim()
        .split(' ')
        .reduce<string[]>((all, token, i, tokens) => {
          if (token === '0' && tokens[i + 1] === 'R') all.push(`${tokens[i - 1]} 0 R`);
          else if (/^\d+$/.test(token) && tokens[i + 1] !== '0' && tokens[i + 1] !== 'R') {
            all.push(token);
          }
          return all;
        }, []),
    );
    return {
      role,
      alt: /\/Alt <FEFF([0-9A-F]*)>/.exec(dict)?.[1],
      kids: items.map((item) => (item.endsWith(' R') ? read(number(item)) : Number(item))),
    };
  };
  const document = number(/\/K (\d+ 0 R)/.exec(root?.[1].dict ?? '')?.[0] ?? '');
  return { root, tree: read(document) as { role: string; kids: unknown[] } };
}
const hex = (text: string) =>
  Array.from(text, (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('');

describe('the structure tree', () => {
  test('nests the elements as the tags nest, and numbers each marked piece on its page', async () => {
    const page = sheet(
      open('H1'),
      box(0),
      close,
      open('Div'),
      open('P'),
      box(1),
      box(2),
      close,
      open('Figure', 'A chart'),
      box(3),
      close,
      close,
    );
    const { objects } = await write([page]);
    const { tree } = treeOf(objects);
    expect(tree.role).toBe('Document');
    expect(tree.kids).toEqual([
      { role: 'H1', kids: [0] },
      {
        role: 'Div',
        kids: [
          { role: 'P', kids: [1, 2] },
          { role: 'Figure', kids: [3], alt: hex('A chart') },
        ],
      },
    ]);
    const content = [...objects.values()].map((o) => latin1(o.stream ?? new Uint8Array())).join('');
    for (const [role, mcid] of [
      ['H1', 0],
      ['P', 1],
      ['P', 2],
      ['Figure', 3],
    ] as const) {
      expect(content).toContain(`/${role} << /MCID ${mcid} >> BDC`);
    }
    expect(content.match(/EMC/g)).toHaveLength(4);
  });

  test('names the tree, says that the file is tagged, and numbers the parents of each page', async () => {
    const { objects } = await write([
      sheet(open('P'), box(), close),
      sheet(open('P'), box(), close),
    ]);
    const catalog = [...objects.values()].find((o) => o.dict.includes('/Type /Catalog'))?.dict;
    expect(catalog).toMatch(/\/StructTreeRoot \d+ 0 R \/MarkInfo << \/Marked true >>/);
    const pages = [...objects.values()].filter((o) => o.dict.includes('/Type /Page '));
    expect(pages.map((o) => /\/StructParents (\d+)/.exec(o.dict)?.[1])).toEqual(['0', '1']);
    expect(pages.every((o) => o.dict.includes('/Tabs /S'))).toBe(true);
    const numbers = [...objects.values()].find((o) => o.dict.includes('/Nums'))?.dict ?? '';
    expect(numbers).toMatch(/\/Nums \[0 \[\d+ 0 R\] 1 \[\d+ 0 R\]\]/);
    const root = [...objects.values()].find((o) => o.dict.includes('/Type /StructTreeRoot'))?.dict;
    expect(root).toContain('/ParentTreeNextKey 2');
  });

  test('marks what is in no element, and what is in an artifact, as an artifact', async () => {
    const page = sheet(
      box(0),
      open('Artifact'),
      open('P'),
      box(1),
      close,
      close,
      open('P'),
      open('Artifact'),
      box(2),
      close,
      box(3),
      close,
    );
    const { objects } = await write([page]);
    const content = [...objects.values()].map((o) => latin1(o.stream ?? new Uint8Array())).join('');
    // The first and the artifacts inside tags, in order: three artifacts and one piece of a P.
    expect(content.match(/\/Artifact BMC/g)).toHaveLength(3);
    expect(content.match(/\/P << \/MCID 0 >> BDC/g)).toHaveLength(1);
    const { tree } = treeOf(objects);
    // The P inside the artifact is no element; the other holds the one piece.
    expect(tree.kids).toEqual([{ role: 'P', kids: [0] }]);
  });

  test('is written with no marks at all where the file is not tagged', async () => {
    const page = sheet(open('P'), box(), close);
    const { objects } = await write([page], { tagged: false });
    const all = [...objects.values()];
    expect(
      all.some((o) => o.dict.includes('StructTreeRoot') || o.dict.includes('StructParents')),
    ).toBe(false);
    expect(all.map((o) => latin1(o.stream ?? new Uint8Array())).join('')).not.toMatch(/BDC|BMC/);
  });

  test('leaves no trace of a page that is refused, and the file is the same for the same pages', async () => {
    const unknown: DisplayCommand = {
      op: 'image',
      assetId: 'nothing',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    };
    const bad = sheet(open('H1'), box(), unknown, close);
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), { fonts: [], subsetter });
    await expect(writer.addPage(bad)).rejects.toThrow('unknown image');
    expect(chunks).toHaveLength(0);
    await writer.addPage(sheet(open('P'), box(), close));
    await writer.finish();
    const { tree } = treeOf(readPdf(concat(chunks)).objects);
    expect(tree.kids).toEqual([{ role: 'P', kids: [0] }]);
    const pages = [sheet(open('P'), box(), close)];
    expect((await write(pages)).bytes).toEqual((await write(pages)).bytes);
  });

  test('refuses tags that do not pair up, nest too deep, or hold bad text', async () => {
    const deep = [
      ...Array.from({ length: 300 }, () => open('Div')),
      ...Array.from({ length: 300 }, () => close),
    ];
    const bad: [DisplayList, string][] = [
      [sheet(close), 'without its start'],
      [sheet(open('P')), 'without its end'],
      [sheet(...deep), 'too deep'],
      [sheet(open('Figure', 'a\ud800'), close), 'lone surrogate'],
      [sheet(open('Figure', 'x'.repeat(5000)), close), 'longer than'],
    ];
    for (const [list, said] of bad) await expect(write([list])).rejects.toThrow(said);
  });

  test('is limited in its elements, as a file would otherwise take more memory than it has', () => {
    const structure = createStructure();
    const tags: PageTags = { nodes: new Array(MOST_ELEMENTS + 1), marks: [] };
    expect(() => structure.check(tags)).toThrow('tagged elements');
    const recorder = recordTags();
    recorder.open('P');
    expect(recorder.leaf()).toEqual({ mcid: 0, role: 'P' });
    recorder.close();
    expect(() => structure.check(recorder.done())).not.toThrow();
  });

  test('refuses a role that is not a standard type, and text or a language that is not clean', async () => {
    for (const role of ['Foo', 'H7', 'p', '']) {
      await expect(write([sheet(open(role), close)])).rejects.toThrow('not a structure type');
    }
    await expect(write([sheet(open('Figure', 'a\u0001b'), close)])).rejects.toThrow('control');
    const turned = { op: 'beginTag', role: 'P', lang: 'en_US' } as DisplayCommand;
    await expect(write([sheet(turned, close)])).rejects.toThrow('language');
    await expect(write([sheet(open('Figure', 'a\tb\nc'), box(), close)])).resolves.toBeDefined();
  });

  test('stops a page as its tags come, not once it has built them all', () => {
    const recorder = recordTags({ elements: 2, marks: 1 });
    recorder.open('Div');
    recorder.open('P');
    expect(() => recorder.open('P')).toThrow('tagged elements');
    expect(recorder.leaf()).toEqual({ mcid: 0, role: 'P' });
    expect(() => recorder.leaf()).toThrow('marked pieces');
  });

  test('leaves out elements that hold no content, and those that hold only such', async () => {
    const page = sheet(
      open('Div'),
      open('P'),
      close,
      open('Div'),
      open('P'),
      close,
      close,
      close,
      open('Table'),
      open('P'),
      box(),
      close,
      open('P'),
      close,
      close,
    );
    const { tree } = treeOf((await write([page])).objects);
    expect(tree.kids).toEqual([{ role: 'Table', kids: [{ role: 'P', kids: [0] }] }]);
  });

  test('writes the parents of many pages as a balanced number tree', async () => {
    const pages = Array.from({ length: 450 }, () => sheet(open('P'), box(), close));
    const { objects, bytes } = await write(pages);
    const leaves = [...objects.values()].filter((o) => o.dict.includes('/Limits'));
    expect(leaves.map((o) => /\/Limits \[(\d+ \d+)\]/.exec(o.dict)?.[1])).toEqual([
      '0 199',
      '200 399',
      '400 449',
    ]);
    const tree = [...objects.values()].find(
      (o) => o.dict.includes('/Kids [') && !o.dict.includes('/Type /Pages'),
    );
    expect(tree?.dict.match(/\d+ 0 R/g)).toHaveLength(3);
    const last = leaves.at(-1)?.dict ?? '';
    expect(last.match(/\d+ \[\d+ 0 R\]/g)).toHaveLength(50);
    // Every page names the entry for it.
    expect(latin1(bytes).match(/\/StructParents 449 /g)).toHaveLength(1);
  });

  test('writes the scope of a header cell as an attribute, and keeps empty cells in their row', async () => {
    const cell = (role: string, scope?: string, drawn = true) => [
      { op: 'beginTag', role, ...(scope && { scope }) } as DisplayCommand,
      ...(drawn ? [box()] : []),
      close,
    ];
    const page = sheet(
      open('Table'),
      open('TR'),
      ...cell('TH', 'Column'),
      ...cell('TH', 'Column'),
      close,
      open('TR'),
      ...cell('TD'),
      ...cell('TD', undefined, false),
      close,
      close,
    );
    const { objects } = await write([page]);
    const dicts = [...objects.values()].map((o) => o.dict);
    expect(
      dicts
        .filter((d) => d.includes('/S /TH'))
        .every((d) => d.includes('/A << /O /Table /Scope /Column >>')),
    ).toBe(true);
    expect(dicts.filter((d) => d.includes('/S /TD'))).toHaveLength(2);
    expect(dicts.filter((d) => d.includes('/S /TD') && d.includes('/Scope'))).toHaveLength(0);
    const { tree } = treeOf(objects);
    expect(JSON.stringify(tree)).toContain('"role":"TR"');
  });

  test('writes a scope only of the two kinds, and only on a header cell', async () => {
    const scoped = (role: string, scope: string) =>
      ({ op: 'beginTag', role, scope }) as never as DisplayCommand;
    for (const [role, scope] of [
      ['TD', 'Column'],
      ['P', 'Row'],
      ['TH', 'Both'],
      ['TH', '/X >> /Y'],
    ] as const) {
      await expect(write([sheet(scoped(role, scope), close)])).rejects.toThrow(
        'only a header cell',
      );
    }
    await expect(write([sheet(scoped('TH', 'Row'), box(), close)])).resolves.toBeDefined();
  });

  test('keeps the names that links lead to in the order of their bytes, a name before those it begins', async () => {
    const destination = (name: string): DisplayCommand => ({
      op: 'anchor',
      blockId: name,
      x: 0,
      y: 0,
    });
    const { objects } = await write([sheet(destination('ab'), destination('a'), destination('B'))]);
    const names =
      [...objects.values()].find((o) => o.dict.includes('/Names [') && o.dict.includes('<42>'))
        ?.dict ?? '';
    const keys = [...names.matchAll(/<([0-9A-F]+)> \[/g)].map(([, hex]) => hex);
    expect(keys).toEqual(['42', '61', '6162']);
  });

  test('writes the columns and rows a cell spans, and refuses a span elsewhere or out of range', async () => {
    const spanned = { op: 'beginTag', role: 'TD', colSpan: 3, rowSpan: 2 } as DisplayCommand;
    const { objects } = await write([
      sheet(open('Table'), open('TR'), spanned, box(), close, close, close),
    ]);
    const cell = [...objects.values()].find((o) => o.dict.includes('/S /TD'))?.dict;
    expect(cell).toContain('/A << /O /Table /ColSpan 3 /RowSpan 2 >>');
    for (const [role, span] of [
      ['P', 2],
      ['TD', 0],
      ['TD', 1.5],
      ['TD', 1001],
    ] as const) {
      const bad = { op: 'beginTag', role, colSpan: span } as never as DisplayCommand;
      await expect(write([sheet(bad, box(), close)])).rejects.toThrow(/spans/);
    }
  });

  test('tags a link as a Link element that holds its annotation, which says where it leads', async () => {
    const link: DisplayCommand = {
      op: 'link',
      rect: { x: 1, y: 1, width: 5, height: 5 },
      target: { url: 'https://a.test/' },
    };
    const pages = [
      sheet(open('P'), box(), link, close),
      sheet(open('P'), box(), link, close, link),
    ];
    const { objects } = await write(pages);
    const dicts = [...objects.entries()];
    const annotations = dicts.filter(([, o]) => o.dict.includes('/Subtype /Link'));
    expect(annotations).toHaveLength(3);
    for (const [, { dict }] of annotations)
      expect(dict).toContain(`/Contents <FEFF${hex('https://a.test/')}>`);
    // Tagged links have keys after their page's: 0 and 1 on the first page, 2 and 3 on the second.
    const parents = annotations.map(([, { dict }]) => /\/StructParent (\d+)/.exec(dict)?.[1]);
    expect(parents).toEqual(['1', '3', undefined]);
    const pageKeys = dicts
      .filter(([, o]) => o.dict.includes('/Type /Page '))
      .map(([, o]) => /\/StructParents (\d+)/.exec(o.dict)?.[1]);
    expect(pageKeys).toEqual(['0', '2']);
    const links = dicts.filter(([, o]) => o.dict.includes('/S /Link'));
    expect(links).toHaveLength(2);
    const [first] = annotations[0] as [number, PdfObject];
    expect(links[0]?.[1].dict).toContain(`<< /Type /OBJR /Obj ${first} 0 R /Pg `);
    const root = dicts.find(([, o]) => o.dict.includes('/Type /StructTreeRoot'))?.[1].dict;
    expect(root).toContain('/ParentTreeNextKey 4');
    const tree = dicts.find(([, o]) => o.dict.includes('/Nums ['))?.[1].dict ?? '';
    expect(tree).toMatch(new RegExp(`1 ${links[0]?.[0]} 0 R`));
  });
  test('a link says its visible text when it has one, else where it leads (adr/0233)', async () => {
    const rect = { x: 1, y: 1, width: 5, height: 5 };
    const pages = [
      sheet(
        open('P'),
        box(),
        { op: 'link', rect, target: { url: 'https://a.test/' }, text: 'the guide' },
        { op: 'link', rect, target: { url: 'https://b.test/' }, text: '  ' },
        close,
      ),
    ];
    const { objects } = await write(pages);
    const contents = [...objects.values()]
      .filter((o) => o.dict.includes('/Subtype /Link'))
      .map((o) => /\/Contents (<[0-9A-F]+>)/.exec(o.dict)?.[1]);
    expect(contents).toEqual([`<FEFF${hex('the guide')}>`, `<FEFF${hex('https://b.test/')}>`]);
  });
});
