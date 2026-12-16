import { describe, expect, test } from 'bun:test';
import { type CliIo, marginFlag, runCli, sizeFlag } from './cli';
import type { PrintOptions } from './options';
import { printHtml } from './server';

const encode = (text: string) => new TextEncoder().encode(text);

/** A CLI over files in memory, printing for real unless `print` is given. */
function harness(files: Record<string, string>, print?: CliIo['print']) {
  const written = new Map<string, Uint8Array>();
  const out: string[] = [];
  const err: string[] = [];
  let asked: PrintOptions | undefined;
  const io: CliIo = {
    read: async (path) => {
      const found = files[path];
      if (found === undefined) throw new Error(`ENOENT: ${path}`);
      return encode(found);
    },
    write: async (path, data) => {
      written.set(path, data);
    },
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    print: (options) => {
      asked = options;
      return (print ?? printHtml)(options);
    },
  };
  return { io, written, out, err, asked: () => asked };
}

describe('flags', () => {
  test('size and margin read like CSS', () => {
    expect(sizeFlag('A5')).toBe('A5');
    expect(sizeFlag('210mm 297mm')).toEqual({ width: '210mm', height: '297mm' });
    expect(sizeFlag('400 600')).toEqual({ width: 400, height: 600 });
    expect(marginFlag('30mm 18mm')).toEqual({
      top: '30mm',
      right: '18mm',
      bottom: '30mm',
      left: '18mm',
    });
    expect(marginFlag('1 2 3')).toEqual({ top: 1, right: 2, bottom: 3, left: 2 });
    expect(() => marginFlag('1 2 3 4 5')).toThrow('one to four');
  });
});

describe('runCli', () => {
  test('prints a file with header, footer and options, flags winning', async () => {
    const { io, written, out, asked } = harness({
      'in.html': '<h1>Hi</h1>',
      'f.html': 'Page <span class="pageNumber"></span>',
      'print.json': JSON.stringify({
        page: { size: 'A4', margins: '10mm' },
        metadata: { author: 'A' },
      }),
    });
    const code = await runCli(
      ['in.html', '--options', 'print.json', '--size', 'A5', '--footer', 'f.html', '--title', 'T'],
      io,
    );
    expect(code).toBe(0);
    expect(asked()).toMatchObject({
      page: { size: 'A5', margins: '10mm' },
      footer: { html: 'Page <span class="pageNumber"></span>' },
      metadata: { author: 'A', title: 'T' },
    });
    const pdf = written.get('in.pdf');
    expect(new TextDecoder().decode(pdf?.slice(0, 5))).toBe('%PDF-');
    expect(out).toEqual(['in.pdf: 1 page\n']);
  });

  test('--prepend and --append read PDF files, in order', async () => {
    const { io, asked } = harness(
      { 'in.html': '<p>x</p>', 'a.pdf': 'A', 'b.pdf': 'B', 'c.pdf': 'C' },
      async () => {
        throw new Error('not printed');
      },
    );
    await runCli(['in.html', '--prepend', 'a.pdf', '--prepend', 'b.pdf', '--append', 'c.pdf'], io);
    const decode = (files?: Uint8Array[]) => files?.map((file) => new TextDecoder().decode(file));
    expect(decode(asked()?.prepend)).toEqual(['A', 'B']);
    expect(decode(asked()?.append)).toEqual(['C']);
  });

  test('--data reads JSON for the templates', async () => {
    const { io, out } = harness({
      'in.html': '<p>{{name}}</p>',
      'd.json': '{"name":"Ann"}',
      'bad.json': '{',
    });
    expect(await runCli(['in.html', '--data', 'd.json'], io)).toBe(0);
    expect(out).toEqual(['in.pdf: 1 page\n']);
    expect(await runCli(['in.html', '--data', 'bad.json'], io)).toBe(2);
  });

  test('--puppeteer-options maps page.pdf() options under --options', async () => {
    const { io, asked, err } = harness({
      'in.html': '<p>x</p>',
      'pp.json': JSON.stringify({ format: 'A5', margin: { top: '1cm' }, scale: 0.5 }),
      'o.json': JSON.stringify({ page: { orientation: 'landscape' } }),
    });
    expect(
      await runCli(['in.html', '--puppeteer-options', 'pp.json', '--options', 'o.json'], io),
    ).toBe(0);
    expect(asked()?.page).toMatchObject({
      size: 'A5',
      orientation: 'landscape',
      margins: { top: '1cm' },
    });
    expect(err.join('')).toContain('scale is not supported');
  });

  test('the wkhtmltopdf command line prints with its flags and files', async () => {
    const { io, asked, written, out } = harness({
      'in.html': '<p>x</p>',
      'f.html': '<div>Page <span class="pageNumber"></span></div>',
    });
    const code = await runCli(
      [
        'wkhtmltopdf',
        '-s',
        'A5',
        '-T',
        '15',
        '--footer-html',
        'f.html',
        '--header-right',
        '[page]',
        'in.html',
        'out.pdf',
      ],
      io,
    );
    expect(code).toBe(0);
    expect(asked()?.page).toMatchObject({ size: 'A5', margins: { top: '15mm' } });
    expect(asked()?.footer?.html).toContain('pageNumber');
    expect(asked()?.header?.html).toContain('{{page}}');
    expect(written.has('out.pdf')).toBe(true);
    expect(out).toEqual(['out.pdf: 1 page\n']);
    const none = harness({});
    expect(await runCli(['wkhtmltopdf', '-s', 'A4'], none.io)).toBe(2);
  });

  test('--sign-cert, --sign-key and --sign-reason ask for a signature', async () => {
    const { io, asked } = harness(
      { 'in.html': '<p>x</p>', 'c.pem': 'C', 'k.pem': 'K' },
      async () => {
        throw new Error('not printed');
      },
    );
    await runCli(
      ['in.html', '--sign-cert', 'c.pem', '--sign-key', 'k.pem', '--sign-reason', 'Ok'],
      io,
    );
    const signature = asked()?.output?.signature;
    expect(new TextDecoder().decode(signature?.certificate)).toBe('C');
    expect(new TextDecoder().decode(signature?.key as Uint8Array)).toBe('K');
    expect(signature?.reason).toBe('Ok');
    await runCli(['in.html', '--linearize'], io);
    expect(asked()?.output).toEqual({ linearized: true });
    const half = harness({ 'in.html': '<p>x</p>', 'c.pem': 'C' });
    expect(await runCli(['in.html', '--sign-cert', 'c.pem'], half.io)).toBe(2);
    expect(await runCli(['in.html', '--sign-reason', 'Ok'], half.io)).toBe(2);
  });

  test('usage errors exit 2, print errors exit 1 with their code', async () => {
    const none = harness({});
    expect(await runCli([], none.io)).toBe(2);
    expect(await runCli(['--nope', 'a.html'], none.io)).toBe(2);
    const bad = harness({ 'in.html': '<p>x</p>' });
    expect(await runCli(['in.html', '--margin', '1 2 3 4 5'], bad.io)).toBe(2);
    expect(await runCli(['in.html', '--size', 'B99'], bad.io)).toBe(1);
    expect(bad.err.at(-1)).toStartWith('error print.invalid_options: page.size');
    expect(bad.written.size).toBe(0);
  });

  test('warnings go to stderr unless quiet', async () => {
    const files = { 'in.html': '<p style="float: left">x</p>' };
    const loud = harness(files);
    await runCli(['in.html', '-o', 'out.pdf'], loud.io);
    expect(loud.err.join('')).toContain('warning html.unsupported');
    const quiet = harness(files);
    await runCli(['in.html', '-o', 'out.pdf', '-q'], quiet.io);
    expect(quiet.err).toEqual([]);
  });
});

test('printHtml prints Thai with the built-in Noto fonts', async () => {
  const result = await printHtml({ html: '<p>Hello สวัสดี</p>' });
  expect(new TextDecoder('latin1').decode(result.pdf)).toContain('NotoSansThai');
});

test('mergePdfs joins printed files with the default printer', async () => {
  const { mergePdfs } = await import('./server');
  const one = await printHtml({ html: '<p>One</p>' });
  const merged = await mergePdfs([one.pdf, one.pdf]);
  expect(merged.pages).toBe(2);
});

test('printHtmlStream streams the same bytes as printHtml', async () => {
  const { printHtmlStream } = await import('./server');
  const whole = await printHtml({ html: '<p>Streamed</p>' });
  const { stream, summary } = printHtmlStream({ html: '<p>Streamed</p>' });
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks)).toEqual(Buffer.from(whole.pdf));
  expect((await summary).pages).toBe(1);
});
