// The spreadsheet readers and the row-to-record mapping (adr/0168), without a database.
import { describe, expect, it } from 'bun:test';
import type { DataSchemaNode } from '@pageloom/core';
import { strToU8, zipSync } from 'fflate';
import { readCsv, sniffDelimiter } from '../src/common/spreadsheet/csv';
import { fieldsOf, rowsToRecords, suggestMapping } from '../src/common/spreadsheet/records';
import { readXlsx, SpreadsheetError, serialToIso } from '../src/common/spreadsheet/xlsx';

/** A small workbook as Excel writes it: shared strings, a date style, an inline string, a gap. */
export function workbook(sheets: Record<string, string>, shared: string[] = []): Uint8Array {
  const names = Object.keys(sheets);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0"?><workbook xmlns="x" xmlns:r="r"><workbookPr/><sheets>${names
        .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships>${names
        .map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}</Relationships>`,
    ),
    'xl/sharedStrings.xml': strToU8(
      `<sst>${shared.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`,
    ),
    'xl/styles.xml': strToU8(
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="2"/></cellXfs></styleSheet>',
    ),
  };
  names.forEach((n, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<worksheet><sheetData>${sheets[n]}</sheetData></worksheet>`,
    );
  });
  return zipSync(files);
}

describe('csv', () => {
  it('reads quotes, doubled quotes, line breaks in fields, CRLF and a BOM', () => {
    const rows = readCsv('\uFEFFname,note\r\n"Ann, Ltd","said ""hi""\nthen left"\r\nBo,\r\n\r\n', {
      maxRows: 10,
    });
    expect(rows).toEqual([
      ['name', 'note'],
      ['Ann, Ltd', 'said "hi"\nthen left'],
      ['Bo', ''],
    ]);
  });

  it('finds semicolons and tabs, and stops at too many rows', () => {
    expect(sniffDelimiter('a;b;c\n1,5;2;3')).toBe(';');
    expect(sniffDelimiter('a\tb\n')).toBe('\t');
    expect(readCsv('a;b\n1,5;2', { maxRows: 5 })).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
    expect(() => readCsv('a\n1\n2\n3', { maxRows: 2 })).toThrow(RangeError);
  });
});

describe('xlsx', () => {
  it('reads shared and inline strings, numbers, booleans, dates and gaps', () => {
    const book = readXlsx(
      workbook(
        {
          Orders: [
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>paid</t></is></c></row>',
            '<row r="2"><c r="A2"><v>1042</v></c><c r="B2" s="1"><v>46376</v></c><c r="C2" t="b"><v>1</v></c><c r="D2" t="str"><f>A2</f><v>yes &amp; no</v></c></row>',
            '<row r="4"><c r="A4" s="2"><v>12.5</v></c></row>',
          ].join(''),
          Other: '',
        },
        ['number', 'date'],
      ),
    );
    expect(book.sheets).toEqual(['Orders', 'Other']);
    expect(book.rows()).toEqual([
      ['number', 'date', null, 'paid'],
      [1042, '2026-12-20', true, 'yes & no'],
      [],
      [12.5],
    ]);
    expect(book.rows('Other')).toEqual([]);
    expect(() => book.rows('Nope')).toThrow(SpreadsheetError);
  });

  it('turns serial days into dates, and refuses what is not a workbook', () => {
    expect(serialToIso(1, false)).toBe('1899-12-31');
    expect(serialToIso(46376.5, false)).toBe('2026-12-20T12:00:00Z');
    expect(serialToIso(0, true)).toBe('1904-01-01');
    expect(() => readXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toThrow(SpreadsheetError);
    expect(() => readXlsx(zipSync({ 'a.txt': strToU8('x') }))).toThrow(SpreadsheetError);
  });

  it('refuses a zip bomb before inflating it', () => {
    const big = zipSync(
      { 'xl/worksheets/sheet1.xml': new Uint8Array(70 * 1024 * 1024) },
      { level: 9 },
    );
    expect(big.length).toBeLessThan(1024 * 1024);
    expect(() => readXlsx(big)).toThrow('too large');
  });
});

const schema: DataSchemaNode = {
  type: 'object',
  required: ['number'],
  properties: {
    number: { type: 'string' },
    paid: { type: 'boolean' },
    customer: {
      type: 'object',
      properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' } },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          qty: { type: 'integer' },
          price: { type: 'number' },
        },
      },
    },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

describe('records', () => {
  const fields = fieldsOf(schema);

  it('lists the fields a column can fill', () => {
    expect(fields.map((f) => f.path)).toEqual([
      'number',
      'paid',
      'customer.name',
      'customer.email',
      'items[].description',
      'items[].qty',
      'items[].price',
    ]);
  });

  it('suggests a field for each header by path or by its last name, once', () => {
    expect(
      suggestMapping(
        ['Number', 'Customer Name', 'email', 'Qty', 'qty', 'Unit price', 'Notes'],
        fields,
      ),
    ).toEqual(['number', 'customer.name', 'customer.email', 'items[].qty', null, null, null]);
  });

  it('joins rows into records by a column, one list item per row, values in their types', () => {
    const rows = [
      ['INV-1', 'yes', 'Ann', 'Desk', '2', '1,200.50'],
      ['INV-1', '', 'ignored', 'Chair', 4, 80],
      [null, null, null, null, null, null],
      ['INV-2', 'no', 'Bo', 'Lamp', 'two', '5'],
    ];
    const mapping = [
      'number',
      'paid',
      'customer.name',
      'items[].description',
      'items[].qty',
      'items[].price',
    ];
    expect(rowsToRecords(rows, { mapping, fields, groupBy: 0 })).toEqual([
      {
        number: 'INV-1',
        paid: true,
        customer: { name: 'Ann' },
        items: [
          { description: 'Desk', qty: 2, price: 1200.5 },
          { description: 'Chair', qty: 4, price: 80 },
        ],
      },
      {
        number: 'INV-2',
        paid: false,
        customer: { name: 'Bo' },
        items: [{ description: 'Lamp', qty: 'two', price: 5 }],
      },
    ]);
    // Without grouping every row is a record; numbers in text fields stay as written.
    expect(rowsToRecords([[1042, 'x']], { mapping: ['number', null], fields })).toEqual([
      { number: '1042' },
    ]);
  });
});
