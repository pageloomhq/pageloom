import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { PdfParseError, pageGraph, parsePdf } from './index';
import { buildStreams, buildTable, simpleObjects } from './test-build';

/** Small deterministic generator, so a failure repeats. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Reads everything the parser offers; anything thrown must be a typed error, never a bug. */
function exercise(bytes: Uint8Array): void {
  try {
    const doc = parsePdf(bytes, { maxSteps: 2_000_000 });
    const pages = Math.min(doc.pageCount, 5);
    for (let n = 1; n <= pages; n++) {
      const page = doc.page(n);
      for (const stream of pageGraph(doc, page).objects.values()) {
        if (
          typeof stream === 'object' &&
          stream !== null &&
          !Array.isArray(stream) &&
          stream.kind === 'stream'
        ) {
          try {
            doc.decode(stream);
          } catch (error) {
            expect(error).toBeInstanceOf(PdfParseError);
          }
        }
      }
    }
  } catch (error) {
    expect(error).toBeInstanceOf(PdfParseError);
    // A wrapped TypeError or RangeError is a bug in the parser.
    expect((error as PdfParseError).cause).toBeUndefined();
  }
}

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PdfParseError);
    return (error as PdfParseError).code;
  }
  return 'none';
}

const seeds = [buildTable(simpleObjects()), buildStreams(simpleObjects())];

describe('mutated files', () => {
  test('flipped bytes', () => {
    const next = random(1);
    for (const seed of seeds) {
      for (let i = 0; i < 1500; i++) {
        const copy = Uint8Array.from(seed);
        for (let k = 0; k < 1 + Math.floor(next() * 4); k++) {
          copy[Math.floor(next() * copy.length)] = Math.floor(next() * 256);
        }
        exercise(copy);
      }
    }
  });

  test('truncated files', () => {
    for (const seed of seeds) {
      for (let n = 0; n < seed.length; n += 3) exercise(seed.subarray(0, n));
    }
  });

  test('cut out, repeated and swapped pieces', () => {
    const next = random(2);
    for (const seed of seeds) {
      for (let i = 0; i < 800; i++) {
        const a = Math.floor(next() * seed.length);
        const b = Math.min(seed.length, a + Math.floor(next() * 80));
        const piece = seed.subarray(a, b);
        const at = Math.floor(next() * seed.length);
        const parts = [seed.subarray(0, at), piece, piece, seed.subarray(at)];
        const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let o = 0;
        for (const p of parts) {
          out.set(p, o);
          o += p.length;
        }
        exercise(out);
      }
    }
  });

  test('random bytes, and a header followed by noise', () => {
    const next = random(3);
    for (let i = 0; i < 300; i++) {
      const noise = Uint8Array.from({ length: Math.floor(next() * 600) }, () =>
        Math.floor(next() * 256),
      );
      exercise(noise);
      exercise(Uint8Array.from([...new TextEncoder().encode('%PDF-1.7\n'), ...noise]));
    }
  });
});

describe('work that a file makes the parser do', () => {
  test('a stream with a wrong length costs one scan, not one for each stream', () => {
    // Thousands of streams with no endstream of their own and one at the very end.
    let text = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
    text += '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
    for (let n = 3; n < 30_000; n++) text += `${n} 0 obj\n<< /Length 1 >>\nstream\nxx\n`;
    text += 'endstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n';
    const bytes = new TextEncoder().encode(text);
    // Read in a few steps for each stream; had every scan been charged in full, the budget would be gone.
    expect(parsePdf(bytes, { maxSteps: 3_000_000 }).pageCount).toBe(0);
    // And the scan is charged: with next to no steps the file is refused.
    expect(codeOf(() => parsePdf(bytes, { maxSteps: 1000 }))).toBe('pdf.limit');
  });

  test('white space and comments are charged', () => {
    const bytes = new TextEncoder().encode(
      `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] ${' '.repeat(1_000_000)} >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n`,
    );
    expect(codeOf(() => parsePdf(bytes, { maxSteps: 1000 }))).toBe('pdf.limit');
    expect(parsePdf(bytes).pageCount).toBe(0);
  });

  test('lengths that are streams with lengths that are streams end at a limit', () => {
    const chain = Array.from({ length: 2000 }, (_, i) => ({
      num: 10 + i,
      body: `<< /Length ${11 + i} 0 R >>\nstream\nabc\nendstream`,
    }));
    const doc = parsePdf(
      buildTable([
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [] >>' },
        ...chain,
      ]),
    );
    expect(codeOf(() => doc.get(10))).toBe('pdf.limit');
  });
});

describe('crafted files', () => {
  const run = (text: string): void => exercise(new TextEncoder().encode(text));

  test('cross-reference sections that loop', () => {
    run(
      '%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 /Root 1 0 R /Prev 9 >>\nstartxref\n9\n%%EOF\n',
    );
    run(
      '%PDF-1.7\n1 0 obj\n<< /Type /XRef /Prev 9 /W [1 1 1] /Size 1 /Length 0 >>\nstream\n\nendstream\nendobj\nstartxref\n9\n%%EOF',
    );
  });

  test('a long chain of Prev sections hits the limit, not the stack', () => {
    let text = '%PDF-1.7\n';
    const starts: number[] = [];
    for (let i = 0; i < 1500; i++) {
      starts.push(text.length);
      const prev = i === 0 ? '' : `/Prev ${starts[i - 1]}`;
      text += `xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 /Root 1 0 R ${prev} >>\n`;
    }
    text += `startxref\n${starts[1499]}\n%%EOF\n`;
    expect(codeOf(() => parsePdf(new TextEncoder().encode(text)))).toBe('pdf.limit');
  });

  test('deep nesting, huge counts and numbers', () => {
    run(`%PDF-1.7\n1 0 obj\n${'['.repeat(100000)}\nendobj\ntrailer\n<< /Root 1 0 R >>\n`);
    run(`%PDF-1.7\nxref\n0 99999999999\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF`);
    run(
      `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 99999999999999999999 0 R >>\nendobj\ntrailer\n<< /Root 1 0 R >>`,
    );
  });

  test('an object stream that holds itself, and one with a huge N', () => {
    const body = zlibSync(new TextEncoder().encode('2 0 << >>'));
    const stm = (n: number, extra = ''): Uint8Array =>
      buildTable([
        { num: 1, body: '<< /Type /Catalog /Pages 3 0 R >>' },
        {
          num: 2,
          body: `/Type /ObjStm /N ${n} /First 4 /Filter /FlateDecode ${extra}`,
          data: body,
        },
        { num: 3, body: '<< /Type /Pages /Kids [] >>' },
      ]);
    exercise(stm(1));
    exercise(stm(2_000_000_000));
  });

  test('a page tree that names one page 2000 times is a loop', () => {
    const kids = Array.from({ length: 2000 }, () => '3 0 R').join(' ');
    const file = buildTable([
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: `<< /Type /Pages /Kids [${kids}] /Count 1000000 >>` },
      { num: 3, body: '<< /Type /Page /MediaBox [0 0 1 1] >>' },
    ]);
    expect(codeOf(() => parsePdf(file))).toBe('pdf.damaged');
    exercise(file);
  });

  test('more pages than the limit', () => {
    const kids = Array.from({ length: 50 }, (_, i) => `${3 + i} 0 R`).join(' ');
    const objects = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: `<< /Type /Pages /Kids [${kids}] /MediaBox [0 0 1 1] >>` },
      ...Array.from({ length: 50 }, (_, i) => ({ num: 3 + i, body: '<< /Type /Page >>' })),
    ];
    expect(codeOf(() => parsePdf(buildTable(objects), { maxPages: 49 }))).toBe('pdf.limit');
    expect(parsePdf(buildTable(objects), { maxPages: 50 }).pageCount).toBe(50);
  });

  test('a graph that reaches thousands of objects is followed, and a file with more than the limit is refused', () => {
    const objects = simpleObjects();
    const many = Array.from({ length: 3000 }, (_, i) => ({
      num: 100 + i,
      body: `<< /Next ${101 + i} 0 R >>`,
    }));
    objects[2] = {
      num: 3,
      body: '<< /Type /Page /Parent 2 0 R /Resources 100 0 R /Contents 4 0 R >>',
    };
    const doc = parsePdf(buildTable([...objects, ...many]));
    expect(pageGraph(doc, doc.page(1)).objects.size).toBe(3002);
    // More objects than the limit allows are refused when the file is opened.
    expect(codeOf(() => parsePdf(buildTable([...objects, ...many]), { maxObjects: 3000 }))).toBe(
      'pdf.limit',
    );
  });
});
