import { describe, expect, test } from 'bun:test';
import type { DisplayCommand, DisplayList, FormFieldSpec } from '@pageloom/display-list';
import { concat, readPdf } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 200, height: 200 },
  commands,
  resources: { fonts: [], images: [] },
});
const field = (spec: Partial<FormFieldSpec>, y = 10): DisplayCommand => ({
  op: 'field',
  rect: { x: 10, y, width: 100, height: 20 },
  field: { name: 'f', kind: 'text', ...spec } as FormFieldSpec,
});

async function write(pages: DisplayList[], change: Partial<PdfResources> = {}) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
    fonts: [],
    subsetter: new Uint8Array(),
    ...change,
  });
  for (const page of pages) await writer.addPage(page);
  await writer.finish();
  const { objects } = readPdf(concat(chunks));
  return [...objects.entries()].map(([id, o]) => ({ id, dict: o.dict }));
}

describe('form fields (adr/0176)', () => {
  test('are widgets listed in the form, with their kind, flags, value and label', async () => {
    const objects = await write([
      sheet(
        field({ name: 'name', label: 'Your name', value: 'Ann', required: true, maxLength: 40 }),
        field({ name: 'notes', kind: 'multiline', readOnly: true }, 40),
        field({ name: 'agree', kind: 'checkbox', checked: true }, 70),
        field({ name: 'size', kind: 'choice', options: ['S', 'M'], value: 'M' }, 100),
        field({ name: 'sign', kind: 'signature' }, 130),
      ),
    ]);
    const widgets = objects.filter(({ dict }) => dict.includes('/Subtype /Widget'));
    expect(widgets).toHaveLength(5);
    const [name, notes, agree, size, sign] = widgets.map(({ dict }) => dict);
    expect(name).toContain('/FT /Tx');
    expect(name).toContain('/Ff 2');
    expect(name).toContain('/MaxLen 40');
    expect(name).toContain('/TU <FEFF');
    expect(notes).toContain(`/Ff ${1 | (1 << 12)}`);
    expect(agree).toContain('/FT /Btn /V /Yes /AS /Yes');
    expect(agree).toMatch(/\/AP << \/N << \/Yes \d+ 0 R \/Off \d+ 0 R >> >>/);
    expect(size).toContain('/FT /Ch');
    expect(size).toContain(`/Ff ${1 << 17}`);
    expect(sign).toContain('/FT /Sig');
    const catalog = objects.find(({ dict }) => dict.includes('/Type /Catalog'))?.dict ?? '';
    const listed = /\/Fields \[([^\]]*)\]/
      .exec(catalog)?.[1]
      ?.trim()
      .split(/ 0 R ?/)
      .filter(Boolean);
    expect(listed?.map(Number)).toEqual(widgets.map(({ id }) => id));
    // A value with no laid-out lines is left to the reader to draw.
    expect(catalog).toContain('/NeedAppearances true');
    expect(objects.some(({ dict }) => dict.includes('/BaseFont /Helvetica'))).toBe(true);
  });

  test('take a number where a name repeats, and are tagged as Form elements', async () => {
    const objects = await write([
      sheet(
        { op: 'beginTag', role: 'Div' },
        { op: 'beginTag', role: 'Artifact' },
        field({ name: 'a' }),
        { op: 'endTag' },
        { op: 'endTag' },
        field({ name: 'a' }, 40),
      ),
    ]);
    const widgets = objects.filter(({ dict }) => dict.includes('/Subtype /Widget'));
    expect(widgets[0]?.dict).toContain('/T <FEFF0061>');
    expect(widgets[1]?.dict).toContain('/T <FEFF0061005F0032>');
    expect(widgets.every(({ dict }) => /\/StructParent \d+/.test(dict))).toBe(true);
    const forms = objects.filter(({ dict }) => dict.includes('/S /Form'));
    expect(forms).toHaveLength(2);
    expect(forms[0]?.dict).toContain(`/Type /OBJR /Obj ${widgets[0]?.id} 0 R`);
  });

  test('a PDF/A file refuses a value that the engine did not lay out', async () => {
    await expect(write([sheet(field({ value: 'x' }))], { pdfA: '2b' })).rejects.toThrow('laid out');
    const objects = await write([sheet(field({}))], { pdfA: '2b' });
    const catalog = objects.find(({ dict }) => dict.includes('/Type /Catalog'))?.dict ?? '';
    expect(catalog).not.toContain('NeedAppearances');
  });

  test('refuses a field that cannot be made', async () => {
    const refused = async (spec: Partial<FormFieldSpec>) =>
      expect(write([sheet(field(spec))])).rejects.toThrow();
    await refused({ name: 'a.b' });
    await refused({ name: '' });
    await refused({ kind: 'radio' as never });
    await refused({ maxLength: 0 });
    await refused({ fontSize: 2 });
    await refused({ label: 'a\u0001' });
    const turned: DisplayCommand[] = [
      { op: 'save' },
      { op: 'transform', m: [0, 1, -1, 0, 0, 0] },
      field({}),
      { op: 'restore' },
    ];
    await expect(write([sheet(...turned)])).rejects.toThrow('transform');
  });
});
