import { zlibSync } from 'fflate';

/** An object of a test file: its text, and the data after it if it is a stream. */
export interface TestObject {
  num: number;
  /** The value, or the dictionary entries (without `<<` `>>`) of a stream. */
  body: string;
  data?: Uint8Array;
}

const enc = new TextEncoder();

function join(parts: (string | Uint8Array)[]): Uint8Array {
  const chunks = parts.map((p) => (typeof p === 'string' ? enc.encode(p) : p));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function objectBytes(o: TestObject): (string | Uint8Array)[] {
  if (!o.data) return [`${o.num} 0 obj\n${o.body}\nendobj\n`];
  return [
    `${o.num} 0 obj\n<< ${o.body} /Length ${o.data.length} >>\nstream\n`,
    o.data,
    '\nendstream\nendobj\n',
  ];
}

/** A file with a classic cross-reference table. */
export function buildTable(
  objects: TestObject[],
  trailer = '/Root 1 0 R',
  header = '%PDF-1.7\n',
): Uint8Array {
  const parts: (string | Uint8Array)[] = [header];
  let at = header.length;
  const offsets = new Map<number, number>();
  for (const o of objects) {
    offsets.set(o.num, at);
    const bytes = objectBytes(o);
    at += bytes.reduce((n, p) => n + (typeof p === 'string' ? enc.encode(p).length : p.length), 0);
    parts.push(...bytes);
  }
  const size = Math.max(...offsets.keys()) + 1;
  let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) {
    const off = offsets.get(n);
    table +=
      off === undefined ? '0000000000 00000 f \n' : `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  parts.push(table, `trailer\n<< /Size ${size} ${trailer} >>\nstartxref\n${at}\n%%EOF\n`);
  return join(parts);
}

/** A file whose plain objects sit in one object stream, with a cross-reference stream. */
export function buildStreams(objects: TestObject[], trailer = '/Root 1 0 R'): Uint8Array {
  const packed = objects.filter((o) => !o.data && o.num !== 1000);
  const streams = objects.filter((o) => o.data);
  const stmNum = Math.max(...objects.map((o) => o.num)) + 1;
  const xrefNum = stmNum + 1;
  const header = packed
    .map((o, i) => `${o.num} ${packed.slice(0, i).reduce((n, p) => n + p.body.length + 1, 0)}`)
    .join(' ');
  const text = `${header}\n${packed.map((o) => o.body).join('\n')}\n`;
  const body = zlibSync(enc.encode(text));
  const all: TestObject[] = [
    ...streams,
    {
      num: stmNum,
      body: `/Type /ObjStm /N ${packed.length} /First ${header.length + 1} /Filter /FlateDecode`,
      data: body,
    },
  ];
  const parts: (string | Uint8Array)[] = ['%PDF-1.7\n'];
  let at = 9;
  const where = new Map<number, number>();
  for (const o of all) {
    where.set(o.num, at);
    const bytes = objectBytes(o);
    at += bytes.reduce((n, p) => n + (typeof p === 'string' ? enc.encode(p).length : p.length), 0);
    parts.push(...bytes);
  }
  const size = xrefNum + 1;
  where.set(xrefNum, at);
  const rows = new Uint8Array(size * 6);
  for (let n = 0; n < size; n++) {
    const p = packed.findIndex((o) => o.num === n);
    const off = where.get(n);
    const [t, a, b] = p >= 0 ? [2, stmNum, p] : off !== undefined ? [1, off, 0] : [0, 0, 0];
    rows.set([t, (a >> 16) & 255, (a >> 8) & 255, a & 255, (b >> 8) & 255, b & 255], n * 6);
  }
  const x: TestObject = {
    num: xrefNum,
    body: `/Type /XRef /Size ${size} /W [1 3 2] /Filter /FlateDecode ${trailer}`,
    data: zlibSync(rows),
  };
  parts.push(...objectBytes(x), `startxref\n${at}\n%%EOF\n`);
  return join(parts);
}

const text = (s: string): Uint8Array => enc.encode(s);

/** A one-page form: catalog 1, pages 2, page 3 (content 4, font 5). */
export function simpleObjects(extra = ''): TestObject[] {
  return [
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >>' },
    {
      num: 3,
      body: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> ${extra} >>`,
    },
    { num: 4, body: '', data: text('BT /F1 12 Tf 72 700 Td (Name) Tj ET') },
    { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
  ];
}
