// wkhtmltopdf's command line as print options (spec, section 14; adr/0109). Files are named, not read:
// the CLI reads them.
import { PAGE_PRESETS, type PagePreset } from '@pageloom/core';
import type { PrintWarning } from '../errors';
import type { Length, PrintOptions } from '../options';

export interface WkhtmltopdfCall {
  options: Omit<PrintOptions, 'html'>;
  /** The HTML file to print, and the PDF to write. */
  input?: string;
  output?: string;
  /** Files of `--header-html` and `--footer-html`, to read into `header.html` and `footer.html`. */
  headerHtml?: string;
  footerHtml?: string;
  warnings: PrintWarning[];
}

/** wkhtmltopdf's flags that take a value, with their short names. */
const VALUED: Record<string, string> = {
  '-s': '--page-size',
  '-O': '--orientation',
  '-T': '--margin-top',
  '-B': '--margin-bottom',
  '-L': '--margin-left',
  '-R': '--margin-right',
};
const TAKES_VALUE = new Set([
  ...Object.values(VALUED),
  '--page-width',
  '--page-height',
  '--header-html',
  '--footer-html',
  '--header-left',
  '--header-center',
  '--header-right',
  '--footer-left',
  '--footer-center',
  '--footer-right',
  '--header-font-size',
  '--footer-font-size',
  '--header-spacing',
  '--footer-spacing',
  '--title',
  '--dpi',
  '--zoom',
  '--javascript-delay',
  '--encoding',
  '--user-style-sheet',
  '--cookie',
  '--custom-header',
  '--replace',
  '--image-quality',
]);
/** Flags with no value that mean nothing here or are what print does anyway. */
const HARMLESS = new Set([
  '--print-media-type',
  '--quiet',
  '-q',
  '--enable-local-file-access',
  '--disable-smart-shrinking',
]);

/** wkhtmltopdf's margins are millimetres unless a unit is given. */
const margin = (value: string): Length => {
  const trimmed = value.trim();
  const bare =
    trimmed !== '' && [...trimmed].every((char) => (char >= '0' && char <= '9') || char === '.');
  return (bare ? `${trimmed}mm` : trimmed) as Length;
};

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** `[page]` and the like as placeholders, the rest as text. */
function substituted(text: string): string {
  const names: Record<string, string> = {
    page: '{{page}}',
    topage: '{{pages}}',
    title: '{{title}}',
    date: '{{date}}',
    section: '{{section}}',
  };
  let out = '';
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf('[', at);
    const close = open < 0 ? -1 : text.indexOf(']', open);
    if (open < 0 || close < 0) {
      out += escapeHtml(text.slice(at));
      break;
    }
    out += escapeHtml(text.slice(at, open));
    const name = text.slice(open + 1, close);
    out += names[name] ?? escapeHtml(`[${name}]`);
    at = close + 1;
  }
  return out;
}

/** A header or footer of up to three texts, left, centre and right. */
function textRow(
  parts: { left?: string | undefined; center?: string | undefined; right?: string | undefined },
  size: number,
): string {
  const cell = (text: string | undefined, align: string) =>
    `<span style="flex: 1; text-align: ${align}">${text === undefined ? '' : substituted(text)}</span>`;
  return `<div style="display: flex; font-size: ${size}pt">${cell(parts.left, 'left')}${cell(parts.center, 'center')}${cell(parts.right, 'right')}</div>`;
}

/** Reads wkhtmltopdf's arguments: flags, then the input and the output. */
export function fromWkhtmltopdfArgs(args: readonly string[]): WkhtmltopdfCall {
  const warnings: PrintWarning[] = [];
  const warn = (message: string) => warnings.push({ code: 'print.not_supported', message });
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (!arg.startsWith('-') || arg === '-') {
      positional.push(arg);
      continue;
    }
    const name = VALUED[arg] ?? arg;
    if (TAKES_VALUE.has(name)) {
      const value = args[i + 1];
      if (value === undefined) {
        warn(`${arg} needs a value; it is left out.`);
        continue;
      }
      values.set(name, value);
      i++;
    } else flags.add(name);
  }

  const page: NonNullable<PrintOptions['page']> = {};
  const size = values.get('--page-size');
  if (size !== undefined) {
    const preset = PAGE_PRESETS.find((name) => name.toLowerCase() === size.toLowerCase());
    if (preset) page.size = preset as PagePreset;
    else warn(`--page-size ${size} is not a known size; A4 is used.`);
  }
  const width = values.get('--page-width');
  const height = values.get('--page-height');
  if (width !== undefined && height !== undefined)
    page.size = { width: margin(width), height: margin(height) };
  if (values.get('--orientation')?.toLowerCase() === 'landscape') page.orientation = 'landscape';
  // wkhtmltopdf's default margins are 10 mm.
  page.margins = {
    top: margin(values.get('--margin-top') ?? '10'),
    right: margin(values.get('--margin-right') ?? '10'),
    bottom: margin(values.get('--margin-bottom') ?? '10'),
    left: margin(values.get('--margin-left') ?? '10'),
  };

  const options: Omit<PrintOptions, 'html'> = { page };
  for (const kind of ['header', 'footer'] as const) {
    const parts = {
      left: values.get(`--${kind}-left`),
      center: values.get(`--${kind}-center`),
      right: values.get(`--${kind}-right`),
    };
    const spacing = values.get(`--${kind}-spacing`);
    const hasText = Object.values(parts).some((part) => part !== undefined);
    if (hasText) {
      const sizeText = values.get(`--${kind}-font-size`);
      const fontSize = sizeText === undefined ? 12 : Number(sizeText) || 12;
      options[kind] = {
        html: textRow(parts, fontSize),
        ...(spacing !== undefined && { distance: margin(spacing) }),
      };
    }
  }
  const title = values.get('--title');
  if (title !== undefined) options.metadata = { title };
  if (flags.has('--no-outline')) options.bookmarks = false;
  if (flags.has('--grayscale') || flags.has('-g'))
    warn('--grayscale is not supported; colours print.');
  for (const name of values.keys()) {
    const used =
      Object.values(VALUED).includes(name) ||
      name.startsWith('--header-') ||
      name.startsWith('--footer-') ||
      ['--page-width', '--page-height', '--title'].includes(name);
    if (!used) warn(`${name} is not supported; it is left out.`);
  }
  for (const flag of flags) {
    if (
      HARMLESS.has(flag) ||
      flag === '--no-outline' ||
      flag === '--outline' ||
      flag === '--grayscale' ||
      flag === '-g'
    )
      continue;
    warn(`${flag} is not supported; it is left out.`);
  }
  if (positional.length > 2) warn('Only one input file is read; the others are left out.');
  const headerHtml = values.get('--header-html');
  const footerHtml = values.get('--footer-html');
  return {
    options,
    ...(positional.length > 0 && { input: positional[0] }),
    ...(positional.length > 1 && { output: positional[positional.length - 1] }),
    ...(headerHtml !== undefined && { headerHtml }),
    ...(footerHtml !== undefined && { footerHtml }),
    warnings,
  };
}
