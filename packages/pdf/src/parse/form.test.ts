import { describe, expect, it } from 'bun:test';
import { parsePdf } from './document';
import { formFields, textString } from './form';
import { buildTable } from './test-build';

// One page with a text field, a field with two named kids (a radio group's buttons are widgets),
// a checkbox and a list.
const file = () =>
  buildTable([
    {
      num: 1,
      body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 8 0 R 9 0 R] /DA (/Helv 0 Tf 0 g) >> >>',
    },
    { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
    {
      num: 3,
      body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Annots [4 0 R 6 0 R 7 0 R 8 0 R 9 0 R] >>',
    },
    {
      num: 4,
      body: '<< /FT /Tx /T (name) /Rect [100 700 300 720] /P 3 0 R /DA (/Helv 11 Tf 0 g) /Ff 4096 /MaxLen 40 >>',
    },
    { num: 5, body: '<< /FT /Btn /Ff 32768 /T (size) /Kids [6 0 R 7 0 R] >>' },
    { num: 6, body: '<< /Parent 5 0 R /Rect [100 600 112 612] /P 3 0 R >>' },
    { num: 7, body: '<< /Parent 5 0 R /Rect [200 600 212 612] >>' },
    {
      num: 8,
      body: '<< /FT /Btn /T <FEFF00410067007200650065> /Rect [100 500 110 510] /P 3 0 R >>',
    },
    {
      num: 9,
      body: '<< /FT /Ch /T (colour) /Opt [(red) [(g) (green)]] /Rect [100 400 200 420] /P 3 0 R >>',
    },
  ]);

describe('form fields', () => {
  it('reads names, kinds, places and choices', () => {
    const fields = formFields(parsePdf(file()));
    expect(fields).toEqual([
      {
        name: 'name',
        kind: 'text',
        widgets: [{ page: 1, x: 100, y: 80, width: 200, height: 20 }],
        multiline: true,
        options: [],
        maxLength: 40,
        fontSize: 11,
      },
      {
        name: 'size',
        kind: 'radio',
        widgets: [
          { page: 1, x: 100, y: 188, width: 12, height: 12 },
          { page: 1, x: 200, y: 188, width: 12, height: 12 },
        ],
        multiline: false,
        options: [],
      },
      {
        name: 'Agree',
        kind: 'checkbox',
        widgets: [{ page: 1, x: 100, y: 290, width: 10, height: 10 }],
        multiline: false,
        options: [],
      },
      {
        name: 'colour',
        kind: 'choice',
        widgets: [{ page: 1, x: 100, y: 380, width: 100, height: 20 }],
        multiline: false,
        options: ['red', 'green'],
      },
    ]);
  });

  it('gives none for a file without a form', () => {
    const plain = buildTable([
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] >>' },
    ]);
    expect(formFields(parsePdf(plain))).toEqual([]);
    expect(textString(null)).toBe('');
  });
});
