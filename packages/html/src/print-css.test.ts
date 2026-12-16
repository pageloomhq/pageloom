import { describe, expect, test } from 'bun:test';
import { type Block, type Run, validateTemplate } from '@pageloom/core';
import { htmlToTemplate } from './index';

const page = (css: string, body: string) =>
  `<!DOCTYPE html><html><head><style>${css}</style></head><body>${body}</body></html>`;
const convert = (css: string, body: string) => {
  const { template, unsupported } = htmlToTemplate(page(css, body));
  const section = template.sections[0] as Record<string, unknown>;
  return {
    template,
    section,
    body: section.body as (Block & Record<string, unknown>)[],
    unsupported,
  };
};

describe('named strings', () => {
  test('string-set on h1 and string() in a margin box give the running title', () => {
    const { section, unsupported, template } = convert(
      'h1 { string-set: chapter content() } @page { @top-center { content: "Book: " string(chapter) } }',
      '<h1>One</h1><p>a</p><h1>Two</h1>',
    );
    const header = section.header as { default: (Block & { runs: Run[] })[] };
    expect(header.default[0]?.runs).toEqual([
      { r: 'text', text: 'Book: ' },
      { r: 'runningTitle', level: 1 },
    ]);
    expect(unsupported).toEqual([]);
    expect(validateTemplate(template).ok).toBe(true);
  });

  test('a string no heading sets, or one set on h4, is reported', () => {
    const { section, unsupported } = convert(
      'h4 { string-set: x content() } @page { @top-center { content: string(y) } }',
      '<h4>Deep</h4>',
    );
    expect(section.header).toBeUndefined();
    expect(unsupported).toEqual([
      'string(y) (no h1 to h3 sets it with string-set)',
      'string-set: x content() (on h4 to h6)',
    ]);
  });
});

describe('generated content', () => {
  const toc =
    '<p><a href="#intro">Introduction</a></p><h2 id="intro">Introduction</h2><p id="body">text</p>';

  test('leader() and target-counter() make a dotted tab stop and a page reference', () => {
    const { body, unsupported, template } = convert(
      "a::after { content: leader('.') target-counter(attr(href), page) }",
      toc,
    );
    const entry = body[0] as Block & { runs: Run[]; paragraph: { tabStops: unknown[] } };
    expect(entry.paragraph.tabStops).toEqual([{ position: 14_400, kind: 'right', leader: 'dot' }]);
    expect(entry.runs.slice(-2)).toEqual([
      { r: 'text', text: '\t' },
      { r: 'ref', target: 'intro', show: 'page' },
    ]);
    expect(unsupported).toEqual([]);
    expect(validateTemplate(template).ok).toBe(true);
  });

  test('target-text() shows the heading title, and ::before text comes first', () => {
    const { body } = convert(
      'a::before { content: "see " } a::after { content: " (" target-text(attr(href)) ")" }',
      toc,
    );
    const runs = (body[0] as Block & { runs: Run[] }).runs;
    expect(runs[0]).toMatchObject({ r: 'text', text: 'see ' });
    expect(runs).toContainEqual({ r: 'ref', target: 'intro', show: 'title' });
  });

  test('::before on a paragraph and attr() add text', () => {
    const { body } = convert('p::before { content: attr(data-n) ". " }', '<p data-n="3">Item</p>');
    const runs = (body[0] as Block & { runs: Run[] }).runs;
    expect(runs.map((r) => (r.r === 'text' ? r.text : r.r)).join('')).toBe('3. Item');
  });

  test('references the engine cannot show are dropped and reported', () => {
    const { body, unsupported } = convert(
      'a::after { content: target-counter(attr(href), page) } a.t::after { content: target-text(attr(href)) }',
      '<p><a href="#nowhere">x</a> <a class="t" href="#body">y</a> <a href="https://e.com">z</a></p><p id="body">b</p>',
    );
    const runs = (body[0] as Block & { runs: Run[] }).runs;
    expect(runs.some((r) => r.r === 'ref')).toBe(false);
    expect(unsupported).toEqual([
      'link to #nowhere in generated content (not a block)',
      'target-counter without a link to an ID',
      'target-text to #body (not a heading)',
    ]);
  });

  test('other content values are reported', () => {
    const { unsupported } = convert('p::after { content: counter(item) }', '<p>a</p>');
    expect(unsupported).toEqual(['value content: counter(item)']);
  });
});

describe('bleed and marks (adr/0129)', () => {
  const pageOf = (css: string, options = {}) => {
    const { template, unsupported } = htmlToTemplate(
      `<style>${css}</style><p>x</p>`,
      options as never,
    );
    return { page: template.sections[0]?.page, unsupported };
  };

  test('@page bleed and marks: crop set the page; auto bleed is 6 pt with marks', () => {
    expect(pageOf('@page { bleed: 3mm; marks: crop }').page).toMatchObject({
      bleed: 8.5,
      cropMarks: true,
    });
    expect(pageOf('@page { marks: crop }').page).toMatchObject({ bleed: 6, cropMarks: true });
    const none = pageOf('@page { bleed: auto }').page;
    expect(none?.bleed).toBeUndefined();
    expect(none?.cropMarks).toBeUndefined();
  });

  test('cross marks and too much bleed are reported; options win over the CSS', () => {
    expect(pageOf('@page { marks: crop cross }').unsupported).toEqual([
      'value @page marks: crop cross',
    ]);
    expect(pageOf('@page { bleed: 2in }').unsupported).toEqual(['value @page bleed: 2in']);
    const forced = pageOf('@page { bleed: 3mm; marks: crop }', {
      page: { bleed: 0, cropMarks: false },
    }).page;
    expect([forced?.bleed, forced?.cropMarks]).toEqual([undefined, undefined]);
  });
});

describe('device-cmyk() (adr/0130)', () => {
  test('stays CMYK, in numbers or percentages; other alphas are not read', () => {
    const { body, template, unsupported } = convert(
      'p { color: device-cmyk(0 20% 1 0.1) } div { background: device-cmyk(0, 0, 0, 1) }',
      '<div><p>x</p></div>',
    );
    expect(JSON.stringify(template)).toContain('"color":"cmyk(0 0.2 1 0.1)"');
    expect(JSON.stringify(body)).toContain('"color":"cmyk(0 0 0 1)"');
    expect(unsupported).toEqual([]);
    expect(convert('p { color: device-cmyk(0 0 0 1 / 50%) }', '<p>x</p>').unsupported).toEqual([
      'value color: device-cmyk(0 0 0 1 / 50%)',
    ]);
    expect(validateTemplate(template).ok).toBe(true);
  });
});
