import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { LayoutBox } from '../contracts/layout';
import type { BreakDecision, KeepIgnored, RunningBox, SectionSetup } from '../contracts/pagination';
import { ROW, rowsBox, splitRows } from '../testing/plugins';
import { contentArea, createPaginator, MAX_PAGES, pageMargins, variantFor } from './paginator';

const running = (height: number): RunningBox => ({
  height,
  layout: () => rowsBox('running', 0),
});

/** A page with room for `height` points of content. */
const section = (height: number, change: Partial<SectionSetup> = {}): SectionSetup => ({
  id: 's',
  size: { width: 200, height: height + 20 },
  margins: { top: 10, right: 10, bottom: 10, left: 10 },
  mirrored: false,
  continuous: false,
  headerDistance: 5,
  footerDistance: 5,
  header: {},
  footer: {},
  underlay: [],
  overlay: [],
  numbering: 'document',
  firstNumber: 1,
  ...change,
});

function paginate(tree: LayoutBox[], setup: SectionSetup, firstPage = 0) {
  const trace: BreakDecision[] = [];
  const adjusted: KeepIgnored[] = [];
  const pages = createPaginator().paginate(tree, setup, {
    firstPage,
    record: (decision) => trace.push(decision),
    adjust: (found) => adjusted.push(found),
    split: (box, at) => splitRows(box, at.at),
  });
  return { pages, trace, adjusted };
}

/** The IDs of the rows on each page, repeated rows first. */
const rows = ({ pages }: ReturnType<typeof paginate>) =>
  pages.map((page) =>
    page.content.flatMap(({ box, repeat = [] }) =>
      [...repeat, ...box.children].map((row) => row.id),
    ),
  );

describe('createPaginator', () => {
  test('keeps what fits exactly on one page', () => {
    const result = paginate([rowsBox('t', 5)], section(5 * ROW));
    expect(result.pages).toHaveLength(1);
    expect(result.trace).toEqual([]);
    expect(result.pages[0]?.content[0]).toMatchObject({
      continues: false,
      box: { x: 10, y: 10 },
    });
  });

  test('splits between rows and repeats the header on later parts', () => {
    const result = paginate([rowsBox('t', 8)], section(5 * ROW));
    expect(rows(result)).toEqual([
      ['t.0', 't.1', 't.2', 't.3', 't.4'],
      ['t.0', 't.5', 't.6', 't.7'],
    ]);
    const [first, second] = result.pages.map((page) => page.content[0]);
    expect(first?.continues).toBe(true);
    expect(second?.repeat?.[0]).toMatchObject({ x: 10, y: 10 });
    expect(second?.box.y).toBe(10 + ROW);
    expect(result.trace).toEqual([
      {
        page: 0,
        boxId: 't',
        reason: 'overflow',
        at: { at: 5 * ROW, cost: 0, kind: 'between-rows' },
      },
    ]);
  });

  test('leaves the minimum rows on both sides of a break', () => {
    const parts = (keep: object) =>
      rows(paginate([rowsBox('t', 10, false, keep)], section(9 * ROW))).map((page) => page.length);
    // One row would be left for the next page, so more move with it, as many as its top needs.
    expect(parts({ minRowsTop: 3, minRowsBottom: 2 })).toEqual([7, 3]);
    expect(parts({ minRowsTop: 2, minRowsBottom: 3 })).toEqual([8, 2]);
    // Two body rows would fit below the first table: too few for this page, so it moves.
    const keep = { minRowsTop: 2, minRowsBottom: 3 };
    const moved = paginate([rowsBox('a', 3), rowsBox('t', 6, true, keep)], section(6 * ROW));
    expect(rows(moved)).toEqual([
      ['a.0', 'a.1', 'a.2'],
      ['t.0', 't.1', 't.2', 't.3', 't.4', 't.5'],
    ]);
    expect(moved.trace.map((d) => [d.boxId, d.reason])).toEqual([['t', 'min-rows']]);
  });

  test('moves on to a page with more room before dividing or failing', () => {
    const setup = section(6 * ROW, {
      header: { first: running(3 * ROW + 5), default: running(0) },
    });
    for (const keep of [{ keepTogether: true }, { allowSplit: false }]) {
      const result = paginate([rowsBox('t', 5, false, keep)], setup);
      expect(result.pages.map((page) => page.content.length)).toEqual([0, 1]);
      expect(result.trace.map((d) => d.reason)).toEqual(['keep-together']);
    }
    const solid = { ...rowsBox('t', 5, false), breaks: [] };
    expect(paginate([solid], setup).pages).toHaveLength(2);
  });

  test('takes even pages from the document, not the section', () => {
    const setup = section(8 * ROW, { header: { even: running(3 * ROW + 5) } });
    const result = paginate([rowsBox('t', 12, false)], setup, 1);
    expect(rows(result).map((page) => page.length)).toEqual([5, 7]);
  });

  test('moves a box that cannot be split, and one that is kept together', () => {
    const solid = { ...rowsBox('b', 3, false), breaks: [] };
    for (const box of [solid, rowsBox('b', 3, false, { keepTogether: true })]) {
      const result = paginate([rowsBox('a', 3), box], section(5 * ROW));
      expect(result.pages.map((page) => page.content.map((f) => f.box.id))).toEqual([['a'], ['b']]);
      expect(result.trace).toHaveLength(1);
    }
  });

  test('splits a kept box that no page can hold', () => {
    const result = paginate([rowsBox('t', 8, false, { keepTogether: true })], section(5 * ROW));
    expect(result.pages).toHaveLength(2);
  });

  test('breaks before and after where asked, without blank pages', () => {
    const tree = [
      rowsBox('a', 1, false, { breakBefore: 'page' }),
      rowsBox('b', 1, false, { breakBefore: 'page', breakAfter: 'page' }),
      rowsBox('c', 1, false, { breakAfter: 'page' }),
    ];
    const result = paginate(tree, section(5 * ROW));
    expect(result.pages.map((page) => page.content.map((f) => f.box.id))).toEqual([
      ['a'],
      ['b'],
      ['c'],
    ]);
    expect(result.trace.map((d) => d.reason)).toEqual(['break-before', 'break-after']);
  });

  test('takes room for the header and footer of each kind of page', () => {
    const setup = section(8 * ROW, {
      header: { first: running(3 * ROW + 5), default: running(0) },
      footer: { even: running(2 * ROW + 5) },
    });
    const result = paginate([rowsBox('t', 20, false)], setup);
    expect(rows(result).map((page) => page.length)).toEqual([5, 6, 8, 1]);
    expect(result.pages[0]?.content[0]?.box.y).toBe(3 * ROW + 10);
  });

  test('numbers pages from the section start and gives an empty section one page', () => {
    const { pages } = paginate([], section(100), 4);
    expect(pages.map((page) => [page.index, page.numbering.number])).toEqual([[4, 5]]);
  });

  test('rejects what it cannot place', () => {
    const solid = { ...rowsBox('b', 3, false), breaks: [] };
    expect(() => paginate([solid], section(2 * ROW))).toThrow('render.block_too_tall');
    // The repeated header leaves no room for another row.
    expect(() => paginate([rowsBox('t', 3)], section(ROW * 1.5))).toThrow('block_too_tall');
    const later = { breakBefore: 'column' as const };
    expect(() => paginate([rowsBox('t', 3, false, later)], section(99))).toThrow('breakBefore');
  });

  test('allows as many pages as the limit and no more', () => {
    // One box a page: dividing one box of that many rows takes the test far longer.
    const pages = (count: number) =>
      paginate(
        Array.from({ length: count }, (_, i) => rowsBox(`b${i}`, 1, false)),
        section(ROW),
      ).pages;
    expect(pages(MAX_PAGES)).toHaveLength(MAX_PAGES);
    expect(() => pages(MAX_PAGES + 1)).toThrow('render.page_limit');
  });

  test('never loses, repeats or reorders a row, and fills no page beyond its room', () => {
    const counts = fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 5 });
    fc.assert(
      fc.property(
        counts,
        fc.integer({ min: 2, max: 12 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 3 }),
        (sizes, room, header, minimum) => {
          const keep = { minRowsTop: minimum, minRowsBottom: minimum };
          const tree = sizes.map((count, i) => rowsBox(`t${i}`, count, header, keep));
          const result = paginate(tree, section(room * ROW));
          const seen = result.pages.flatMap((page) =>
            page.content.flatMap(({ box }) => box.children.map((row) => row.id)),
          );
          expect(seen).toEqual(tree.flatMap((box) => box.children.map((row) => row.id)));
          for (const page of result.pages) {
            expect(page.content.length).toBeGreaterThan(0);
            for (const { box, repeat = [] } of page.content) {
              expect(box.y + box.height).toBeLessThanOrEqual(10 + room * ROW);
              const continued = box.children[0]?.id !== `${box.id}.0`;
              expect(repeat.map((row) => row.id)).toEqual(
                continued && header ? [`${box.id}.0`] : [],
              );
            }
          }
        },
      ),
    );
  });
});

describe('the last page', () => {
  test('takes the last variant over the others, and null shows nothing', () => {
    const [a, b, c, d] = [running(1), running(2), running(3), running(4)];
    const all = { default: a, first: b, even: c, last: d };
    expect(variantFor(all, 0, 0, true)).toBe(d);
    expect(variantFor(all, 0, 0)).toBe(b);
    expect(variantFor(all, 1, 0)).toBe(c);
    expect(variantFor(all, 2, 0)).toBe(a);
    expect(variantFor({ ...all, last: null }, 0, 0, true)).toBeUndefined();
    expect(variantFor({ ...all, even: null }, 1, 0)).toBeUndefined();
    expect(variantFor({ default: a }, 3, 0, true)).toBe(a);
  });

  test('a page with no header or footer has the room of its margins', () => {
    const setup = section(8 * ROW, { footer: { default: running(2 * ROW + 5), even: null } });
    const result = paginate([rowsBox('t', 20, false)], setup);
    expect(rows(result).map((page) => page.length)).toEqual([6, 8, 6]);
  });

  test('keeps what fits above a taller last footer where it is', () => {
    // The last page has room for five rows.
    const setup = section(8 * ROW, { footer: { last: running(3 * ROW + 5) } });
    const result = paginate([rowsBox('t', 10, false)], setup);
    expect(rows(result).map((page) => page.length)).toEqual([8, 2]);
    expect(result.trace).toHaveLength(1);
  });

  test('moves what does not fit above a taller last footer to a new last page', () => {
    const setup = section(8 * ROW, { footer: { last: running(3 * ROW + 5) } });
    const result = paginate([rowsBox('t', 14, false)], setup);
    expect(rows(result).map((page) => page.length)).toEqual([8, 5, 1]);
    // Only the decisions of the pages kept are recorded.
    expect(result.trace.map((decision) => decision.page)).toEqual([0, 1]);
  });

  test('moves content below a taller last header', () => {
    const setup = section(8 * ROW, { header: { last: running(2 * ROW + 5) } });
    const result = paginate([rowsBox('t', 3, false)], setup);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.content[0]?.box.y).toBe(2 * ROW + 10);
  });

  test('keeps content on a page that fits only as the last page', () => {
    // Too little room for a row beside both the default footer and the last header, but enough
    // beside the last header alone.
    const setup = section(3 * ROW, {
      header: { last: running(2 * ROW) },
      footer: { default: running(ROW), last: running(0) },
    });
    const result = paginate([rowsBox('t', 1, false)], setup);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.content[0]?.box.y).toBe(2 * ROW + 5);
  });

  test('gives the last page only its header and footer when it has no room for content', () => {
    // The last page's header and footer leave ten points: less than a row.
    const setup = section(3 * ROW, {
      header: { last: running(ROW) },
      footer: { default: running(ROW), last: running(2 * ROW) },
    });
    const result = paginate([rowsBox('t', 1, false)], setup);
    expect(rows(result)).toEqual([['t.0'], []]);
    expect(result.trace).toEqual([{ page: 0, boxId: 't', reason: 'last-page' }]);
  });

  test('never loses a row, and every page fits the header and footer it shows', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 3, max: 10 }),
        fc.integer({ min: 0, max: 2 }),
        fc.integer({ min: 0, max: 2 }),
        fc.boolean(),
        (sizes, room, lastHeader, lastFooter, keepTogether) => {
          const setup = section(room * ROW, {
            header: { default: running(0), last: running(lastHeader * ROW) },
            footer: { default: running(ROW), last: running(lastFooter * ROW) },
          });
          const tree = sizes.map((count, i) => rowsBox(`t${i}`, count, false, { keepTogether }));
          const result = paginate(tree, setup);
          const seen = result.pages.flatMap((page) =>
            page.content.flatMap(({ box }) => box.children.map((row) => row.id)),
          );
          expect(seen).toEqual(tree.flatMap((box) => box.children.map((row) => row.id)));
          const lastIndex = result.pages.length - 1;
          for (const [index, page] of result.pages.entries()) {
            const area = contentArea(setup, index, 0, index === lastIndex);
            for (const { box } of page.content) {
              expect(box.y).toBeGreaterThanOrEqual(area.top - 0.001);
              expect(box.y + box.height).toBeLessThanOrEqual(area.bottom + 0.001);
            }
          }
          const pages = result.trace.map((decision) => decision.page);
          expect(new Set(pages).size).toBe(pages.length);
        },
      ),
    );
  });
});

describe('page margins', () => {
  const margins = { top: 10, right: 20, bottom: 10, left: 30 };
  const first = { top: 40, right: 25, bottom: 10, left: 25 };

  test('the first page of a section may have margins of its own', () => {
    const setup = section(100, { margins, firstPageMargins: first });
    expect(pageMargins(setup, 0)).toEqual(first);
    expect(pageMargins(setup, 1)).toEqual(margins);
  });

  test('mirrored pages swap the sides on the even pages of the document', () => {
    const setup = section(100, { margins, mirrored: true });
    expect(pageMargins(setup, 0).left).toBe(30);
    expect(pageMargins(setup, 1)).toEqual({ ...margins, left: 20, right: 30 });
    expect(pageMargins(setup, 2).left).toBe(30);
    // A section that starts on an even page starts with the swapped margins.
    expect(pageMargins(setup, 0, 1)).toEqual({ ...margins, left: 20, right: 30 });
    expect(pageMargins(section(100, { margins }), 1)).toEqual(margins);
  });

  test('content is placed and room is made from the margins of its own page', () => {
    const setup = section(5 * ROW, { margins, firstPageMargins: first, mirrored: true });
    const { pages } = paginate([rowsBox('t', 8)], setup);
    expect(pages.map((page) => page.content[0]?.box.x)).toEqual([25, 20, 30]);
    expect(pages.map((page) => page.content[0]?.box.y)).toEqual([40, 30, 30]);
    // The first page has 30 points less room, so two rows fewer than the five of a later page.
    expect(rows({ pages, trace: [], adjusted: [] })[0]).toHaveLength(3);
  });
});

describe('keeping with the next', () => {
  const kept = (id: string, count = 1, change: object = {}) =>
    rowsBox(id, count, false, { keepWithNext: true, ...change });
  const ids = (result: ReturnType<typeof paginate>) =>
    result.pages.map((page) => page.content.map(({ box }) => box.id));

  test('moves a box to the next page when what follows it would not start beside it', () => {
    const room = section(5 * ROW);
    const result = paginate([rowsBox('a', 4, false), kept('h'), rowsBox('t', 3, false)], room);
    expect(ids(result)[0]).toEqual(['a']);
    expect(ids(result)[1]).toEqual(['h', 't']);
    expect(result.trace).toEqual([{ page: 0, boxId: 'h', reason: 'keep-with-next' }]);
    // Without the rule the heading stays alone at the foot of the page.
    const plain = paginate(
      [rowsBox('a', 4, false), rowsBox('h', 1, false), rowsBox('t', 3, false)],
      room,
    );
    expect(ids(plain)[0]).toEqual(['a', 'h']);
  });

  test('stays where it is when the first part of what follows fits beside it', () => {
    // Three rows are left: the heading and the first two rows of a table, though not all of it.
    const result = paginate(
      [rowsBox('a', 2, false), kept('h'), rowsBox('t', 4, false)],
      section(5 * ROW),
    );
    expect(ids(result)[0]).toEqual(['a', 'h', 't']);
    expect(result.trace.map((found) => found.reason)).toEqual(['overflow']);
  });

  test('holds a chain together, and it ends at a forced break', () => {
    const room = section(5 * ROW);
    const chain = paginate(
      [rowsBox('a', 3, false), kept('h1'), kept('h2'), rowsBox('t', 3, false)],
      room,
    );
    expect(ids(chain)[0]).toEqual(['a']);
    expect(ids(chain)[1]).toEqual(['h1', 'h2', 't']);
    const ended = paginate(
      [rowsBox('a', 4, false), kept('h'), rowsBox('t', 3, false, { breakBefore: 'page' })],
      room,
    );
    expect(ids(ended)[0]).toEqual(['a', 'h']);
  });

  test('moves nothing from the top of a page, which would not help', () => {
    // The heading and the whole of what follows are taller than a page.
    const result = paginate(
      [kept('h'), rowsBox('s', 2, false, { keepTogether: true })],
      section(2 * ROW),
    );
    expect(ids(result)).toEqual([['h'], ['s']]);
    // And a box with nothing after it is placed as it is.
    expect(ids(paginate([rowsBox('a', 1, false), kept('z')], section(5 * ROW)))).toEqual([
      ['a', 'z'],
    ]);
  });
});

describe('forced and conditional breaks', () => {
  const ids = (result: ReturnType<typeof paginate>) =>
    result.pages.map((page) => page.content.map(({ box }) => box.id));
  /** A box that is only a request: no height and nothing to show. */
  const request = (id: string, keep: object): LayoutBox => ({ ...rowsBox(id, 0, false), keep });
  const room = section(5 * ROW);

  test('a break to an odd or even page leaves a page blank only when it must', () => {
    const odd = paginate(
      [rowsBox('a', 1, false), rowsBox('b', 1, false, { breakBefore: 'oddPage' })],
      room,
    );
    expect(ids(odd)).toEqual([['a'], [], ['b']]);
    expect(odd.trace).toEqual([
      { page: 0, boxId: 'b', reason: 'break-before' },
      { page: 1, boxId: 'b', reason: 'blank-page' },
    ]);
    const even = paginate(
      [rowsBox('a', 1, false), rowsBox('b', 1, false, { breakBefore: 'evenPage' })],
      room,
    );
    expect(ids(even)).toEqual([['a'], ['b']]);
    expect(even.trace.map((found) => found.reason)).toEqual(['break-before']);
  });

  test('counts pages of the document, so a later section starts where the earlier ended', () => {
    const odd = { breakBefore: 'oddPage' as const };
    // The section starts on the second sheet of the document, which is even: an odd page is the next.
    expect(ids(paginate([rowsBox('a', 1, false, odd)], room, 1))).toEqual([[], ['a']]);
    expect(ids(paginate([rowsBox('a', 1, false, odd)], room, 2))).toEqual([['a']]);
    // A box at the top of the first page that asks for an even one has a blank page before it.
    expect(ids(paginate([rowsBox('a', 1, false, { breakBefore: 'evenPage' })], room))).toEqual([
      [],
      ['a'],
    ]);
  });

  test('breaking after a box is the same as breaking before the next, and never trails', () => {
    const result = paginate(
      [rowsBox('a', 1, false, { breakAfter: 'evenPage' }), rowsBox('b', 1, false)],
      room,
    );
    expect(ids(result)).toEqual([['a'], ['b']]);
    expect(result.trace).toEqual([{ page: 0, boxId: 'a', reason: 'break-after' }]);
    expect(ids(paginate([rowsBox('a', 1, false, { breakAfter: 'oddPage' })], room))).toEqual([
      ['a'],
    ]);
  });

  test('breaks only if less than the room asked for is left', () => {
    const before = (less: number | 'content', rows = 3) =>
      ids(
        paginate(
          [rowsBox('a', 3, false), rowsBox('b', rows, false, { breakBeforeIfLessThan: less })],
          room,
        ),
      );
    // Two rows, 40 points, are left.
    expect(before(41)).toEqual([['a'], ['b']]);
    expect(before(40, 1)).toEqual([['a', 'b']]);
    expect(before('content', 3)).toEqual([['a'], ['b']]);
    expect(before('content', 2)).toEqual([['a', 'b']]);
    // A box taller than a page asks for a whole page.
    expect(before('content', 8)[0]).toEqual(['a']);
    const result = paginate(
      [rowsBox('a', 3, false), rowsBox('b', 1, false, { breakBeforeIfLessThan: 41 })],
      room,
    );
    expect(result.trace).toEqual([{ page: 0, boxId: 'b', reason: 'break-if-less-than' }]);
    // At the top of a page it never makes an empty one.
    expect(ids(paginate([rowsBox('b', 1, false, { breakBeforeIfLessThan: 500 })], room))).toEqual([
      ['b'],
    ]);
  });

  test('a request is carried out by the next box, and trailing or doubled ones make no empty page', () => {
    const page = request('m', { breakBefore: 'page' });
    expect(ids(paginate([rowsBox('a', 1, false), page, rowsBox('b', 1, false)], room))).toEqual([
      ['a'],
      ['b'],
    ]);
    expect(ids(paginate([rowsBox('a', 1, false), page], room))).toEqual([['a']]);
    expect(ids(paginate([page, rowsBox('a', 1, false)], room))).toEqual([['a']]);
    expect(
      ids(
        paginate(
          [
            rowsBox('a', 1, false),
            page,
            request('n', { breakBefore: 'page' }),
            rowsBox('b', 1, false),
          ],
          room,
        ),
      ),
    ).toEqual([['a'], ['b']]);
    // A conditional request applies to what follows it.
    const maybe = request('c', { breakBeforeIfLessThan: 50 });
    expect(ids(paginate([rowsBox('a', 3, false), maybe, rowsBox('b', 1, false)], room))).toEqual([
      ['a'],
      ['b'],
    ]);
    expect(ids(paginate([rowsBox('a', 1, false), maybe, rowsBox('b', 1, false)], room))).toEqual([
      ['a', 'b'],
    ]);
    // And an odd-page request beats a plain one.
    const both = paginate(
      [
        rowsBox('a', 1, false),
        page,
        request('o', { breakBefore: 'oddPage' }),
        rowsBox('b', 1, false),
      ],
      room,
    );
    expect(ids(both)).toEqual([['a'], [], ['b']]);
  });

  test('leaves no empty page but those a break to an odd or even page asked for', () => {
    const kind = fc.constantFrom<'page' | 'oddPage' | 'evenPage' | undefined>(
      undefined,
      undefined,
      'page',
      'oddPage',
      'evenPage',
    );
    const item = fc.record({
      rows: fc.integer({ min: 0, max: 7 }),
      before: kind,
      after: kind,
      less: fc.option(fc.integer({ min: 0, max: 120 }), { nil: undefined }),
    });
    fc.assert(
      fc.property(
        fc.array(item, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 0, max: 3 }),
        (items, first) => {
          const tree = items.map(({ rows, before, after, less }, i) =>
            rowsBox(`b${i}`, rows, false, {
              ...(before && { breakBefore: before }),
              ...(after && { breakAfter: after }),
              ...(less !== undefined && { breakBeforeIfLessThan: less }),
            }),
          );
          const result = paginate(tree, room, first);
          const placed = result.pages.flatMap((page) => page.content.map(({ box }) => box.id));
          // With nothing to place there is the one page that a document needs.
          if (placed.length === 0) return expect(result.pages).toHaveLength(1);
          // Boxes keep their order, a divided one counts once, and requests are not placed.
          const once = placed.filter((id, i) => id !== placed[i - 1]);
          const shown = items
            .map((one, i) => ({ one, id: `b${i}` }))
            .filter(
              ({ one }) => one.rows > 0 || !(one.before || one.after || one.less !== undefined),
            )
            .map(({ id }) => id);
          expect(once).toEqual(shown);
          const blanks = result.trace
            .filter((found) => found.reason === 'blank-page')
            .map((found) => found.page);
          for (const [i, page] of result.pages.entries()) {
            if (page.content.length === 0) expect(blanks).toContain(first + i);
          }
          // A box that asks for an odd or even page starts on one, the first time it is on a page.
          const seen = new Set<string>();
          for (const [i, page] of result.pages.entries()) {
            for (const { box } of page.content) {
              const asked = items[Number(box.id.slice(1))]?.before;
              if (!seen.has(box.id) && (asked === 'oddPage' || asked === 'evenPage')) {
                expect((first + i) % 2).toBe(asked === 'oddPage' ? 0 : 1);
              }
              seen.add(box.id);
            }
          }
        },
      ),
      { seed: 11, numRuns: 200 },
    );
  });
});

describe('anchors and rolls', () => {
  const ids = (result: ReturnType<typeof paginate>) =>
    result.pages.map((page) => page.content.map(({ box }) => box.id));
  const at = (result: ReturnType<typeof paginate>, page: number, id: string) =>
    result.pages[page]?.content.find(({ box }) => box.id === id)?.box;
  const room = section(5 * ROW);

  test('a box anchored to the foot of a page stands there, and the rest flows above it', () => {
    const result = paginate(
      [
        rowsBox('a', 1, false),
        rowsBox('s', 1, false, { anchor: 'bottomOfPage' }),
        rowsBox('b', 4, false),
      ],
      room,
    );
    // The page is 10 to 110: the anchor takes 90 to 110, and b has room for three rows above it.
    expect(at(result, 0, 's')?.y).toBe(90);
    expect(at(result, 0, 'b')?.y).toBe(30);
    expect(ids(result)).toEqual([['a', 's', 'b'], ['b']]);
    for (const { box } of result.pages[0]?.content ?? []) {
      if (box.id !== 's') expect(box.y + box.height).toBeLessThanOrEqual(90 + 0.001);
    }
  });

  test('moves to a new page when there is no room left for it', () => {
    const result = paginate(
      [rowsBox('a', 5, false), rowsBox('s', 1, false, { anchor: 'bottomOfPage' })],
      room,
    );
    expect(ids(result)).toEqual([['a'], ['s']]);
    expect(at(result, 1, 's')?.y).toBe(90);
    expect(() => paginate([rowsBox('s', 6, false, { anchor: 'bottomOfPage' })], room)).toThrow(
      'does not fit',
    );
  });

  test('boxes anchored to the last page wait for it, and stand together at its foot', () => {
    const last = { anchor: 'bottomOfLastPage' as const };
    const result = paginate(
      [
        rowsBox('t1', 1, false, last),
        rowsBox('a', 7, false),
        rowsBox('t2', 1, false, last),
        rowsBox('b', 1, false),
      ],
      room,
    );
    expect(ids(result)).toEqual([['a'], ['a', 'b', 't1', 't2']]);
    expect(at(result, 1, 't1')?.y).toBe(70);
    expect(at(result, 1, 't2')?.y).toBe(90);
    // With no room left they start a page of their own, and a document of only these has one page.
    const full = paginate([rowsBox('a', 5, false), rowsBox('t', 2, false, last)], room);
    expect(ids(full)).toEqual([['a'], ['t']]);
    expect(at(full, 1, 't')?.y).toBe(70);
    expect(ids(paginate([rowsBox('t', 1, false, last)], room))).toEqual([['t']]);
  });

  test('a roll is one page as long as its content, and divides where a PDF cannot hold it', () => {
    const roll = (height: number) =>
      section(height, { continuous: true, size: { width: 200, height } });
    const one = paginate([rowsBox('a', 3, false), rowsBox('b', 2, false)], roll(5000));
    expect(one.pages).toHaveLength(1);
    // The top margin, five rows and the foot margin.
    expect(one.pages[0]?.size).toEqual({ width: 200, height: 10 + 5 * ROW + 10 });
    // Anchors mean nothing on a roll.
    const anchored = paginate([rowsBox('a', 1, false, { anchor: 'bottomOfPage' })], roll(5000));
    expect(anchored.pages[0]?.size.height).toBe(10 + ROW + 10);
    const forced = paginate(
      [rowsBox('a', 2, false), rowsBox('b', 1, false, { breakBefore: 'page' })],
      roll(5000),
    );
    expect(forced.pages.map((page) => page.size.height)).toEqual([
      10 + 2 * ROW + 10,
      10 + ROW + 10,
    ]);
    const long = paginate([rowsBox('a', 30, false)], roll(200));
    expect(long.pages.length).toBeGreaterThan(1);
    for (const page of long.pages.slice(0, -1)) expect(page.size.height).toBeLessThanOrEqual(200);
  });
});

describe('keeps that cannot be honoured', () => {
  const room = section(5 * ROW);

  test('say so when a box that should stay whole is taller than a page', () => {
    const result = paginate([rowsBox('k', 8, false, { keepTogether: true })], room);
    expect(result.adjusted).toEqual([{ blockId: 'k', rule: 'keepTogether', page: 0 }]);
    // One that a later page can hold is moved, which ignores nothing.
    const moved = paginate(
      [rowsBox('a', 3, false), rowsBox('k', 4, false, { keepTogether: true })],
      room,
    );
    expect(moved.adjusted).toEqual([]);
  });

  test('say so when the minimum rows cannot be kept, or a keep with the next would not help', () => {
    const rows = rowsBox('t', 2, false, { minRowsTop: 2, minRowsBottom: 2 });
    expect(paginate([rows], section(ROW)).adjusted).toEqual([
      { blockId: 't', rule: 'minRows', page: 0 },
    ]);
    const kept = rowsBox('h', 1, false, { keepWithNext: true });
    const whole = rowsBox('s', 2, false, { keepTogether: true });
    expect(paginate([kept, whole], section(2 * ROW)).adjusted).toEqual([
      { blockId: 'h', rule: 'keepWithNext', page: 0 },
    ]);
  });

  test('say nothing when every rule was honoured', () => {
    const tree = [
      rowsBox('a', 4, false),
      rowsBox('h', 1, false, { keepWithNext: true }),
      rowsBox('t', 3, false, { keepTogether: true }),
    ];
    expect(paginate(tree, room).adjusted).toEqual([]);
  });
});
