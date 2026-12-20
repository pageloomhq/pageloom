// Imports (build item 3.10, adr/0146): a pdfme template, an HTML document or a fillable PDF becomes
// a draft template of the workspace, with a report of what was lost. Pictures and PDFs become
// assets; the template passes the schema like any other (the linter's notes come back with it).
import {
  convertPdfme,
  type PageloomError,
  type PdfmeResult,
  type TemplateDocument,
} from '@pageloom/core';
import { type FormField, formFields, PdfParseError, parsePdf } from '@pageloom/pdf';
import type { Static } from 'temenos';
import { BundleError, unpackBundle } from '../../common/bundle';
import { HtmlProblems, htmlToRender } from '../../common/html';
import { assetsService, pdfPages } from '../assets/assets.service';
import { fontsService } from '../fonts/fonts.service';
import { templatesService } from '../templates/templates.service';
import { type ImportBody, ImportError, type ImportResult } from './imports.schema';

type Problem = { code: string; message: string; path?: string; stage: string };

function failed(errors: Problem[]): never {
  throw ImportError.IMPORT_FAILED(errors[0]?.message, { details: { errors } });
}

const problem = (code: string, message: string, path?: string): Problem => ({
  code,
  message,
  stage: 'import',
  ...(path !== undefined && { path }),
});

/** Bytes of a base64 string or data URL, or undefined. */
function base64(value: string): Uint8Array | undefined {
  const comma = value.startsWith('data:') ? value.indexOf(',') : -1;
  const text = comma >= 0 ? value.slice(comma + 1) : value;
  const bytes = new Uint8Array(Buffer.from(text, 'base64'));
  return bytes.length > 0 ? bytes : undefined;
}

/** Replaces asset IDs the converter chose by the IDs they were stored under. */
function renamed(template: TemplateDocument, ids: Map<string, string>): TemplateDocument {
  if (ids.size === 0) return template;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] =
        key === 'assetId' && typeof item === 'string' ? (ids.get(item) ?? item) : walk(item);
    }
    return out;
  };
  return walk(template) as TemplateDocument;
}

/** A PDF asset's bytes and page sizes. */
async function pdfAsset(assetId: string) {
  const file = await assetsService.bytesOf(assetId);
  if (file.kind !== 'pdf')
    failed([problem('import.not_a_pdf', 'The asset is not a PDF.', 'assetId')]);
  return { data: file.data, pages: pdfPages(file.data) };
}

const MM = 25.4 / 72;
const mm = (points: number) => Math.round(points * MM * 1000) / 1000;

/** A fillable PDF's fields as a pdfme template over the PDF, so one converter places both. */
function pdfmeOfForm(fields: FormField[], pageCount: number, warnings: Problem[]) {
  const schemas: Record<string, unknown>[][] = Array.from({ length: pageCount }, () => []);
  for (const field of fields) {
    // Check boxes and radio buttons need the form-field block, which has no plugin yet.
    if (field.kind !== 'text' && field.kind !== 'choice') {
      warnings.push(
        problem(
          'import.form_field_skipped',
          `${field.name}: ${field.kind} fields are not imported yet.`,
          field.name,
        ),
      );
      continue;
    }
    field.widgets.forEach((widget, i) => {
      const place = {
        position: { x: mm(widget.x), y: mm(widget.y) },
        width: mm(widget.width),
        height: mm(widget.height),
      };
      const page = schemas[widget.page - 1];
      if (!page) return;
      if (field.kind === 'choice') {
        page.push({ ...place, type: 'select', name: field.name, options: field.options });
      } else {
        page.push({
          ...place,
          type: 'text',
          name: field.widgets.length > 1 ? `${field.name}#${i + 1}` : field.name,
          fontSize: field.fontSize ?? Math.min(12, Math.max(6, widget.height * 0.6)),
        });
      }
    });
  }
  return { basePdf: 'pdf', schemas };
}

async function fromPdfme(
  userId: string,
  body: Static<typeof ImportBody>,
  warnings: Problem[],
  stored: string[],
): Promise<TemplateDocument> {
  if (!body.source || typeof body.source !== 'object' || Array.isArray(body.source)) {
    return failed([problem('import.invalid', 'source must be a pdfme template.', 'source')]);
  }
  const source = body.source as Record<string, unknown>;
  let basePdf: { assetId: string; pages: { width: number; height: number }[] } | undefined;
  if (body.assetId) {
    basePdf = { assetId: body.assetId, pages: (await pdfAsset(body.assetId)).pages };
  } else if (typeof source.basePdf === 'string') {
    const bytes = base64(source.basePdf);
    if (!bytes)
      return failed([problem('import.invalid', 'basePdf is not base64.', 'source.basePdf')]);
    const saved = await assetsService.add(userId, bytes, `${body.name}.pdf`);
    if (saved.kind !== 'pdf') {
      return failed([problem('import.not_a_pdf', 'basePdf is not a PDF.', 'source.basePdf')]);
    }
    stored.push(saved.id);
    basePdf = { assetId: saved.id, pages: pdfPages(bytes) };
  }
  return converted(userId, convertPdfme(source, basePdf ? { basePdf } : {}), warnings, stored);
}

async function converted(
  userId: string,
  result: PdfmeResult,
  warnings: Problem[],
  stored: string[],
): Promise<TemplateDocument> {
  if (!result.ok) return failed(result.errors.map((error) => ({ ...error, stage: 'import' })));
  warnings.push(
    ...result.warnings.map((warning: PageloomError) => ({ ...warning, stage: 'import' })),
  );
  const ids = new Map<string, string>();
  for (const embedded of result.assets) {
    const bytes =
      embedded.encoding === 'base64'
        ? new Uint8Array(Buffer.from(embedded.data, 'base64'))
        : new TextEncoder().encode(embedded.data);
    try {
      const saved = await assetsService.add(userId, bytes, embedded.id);
      ids.set(embedded.id, saved.id);
      stored.push(saved.id);
    } catch (error) {
      const reason = (error as { details?: { code?: string } }).details?.code;
      if (!reason) throw error;
      warnings.push(
        problem(
          'import.asset_rejected',
          `The picture ${embedded.id} could not be kept (${reason}).`,
        ),
      );
    }
  }
  const template = renamed(result.template, ids);
  // A template renders with the fonts it lists: one without gets the bundled Noto Sans.
  return template.fonts && template.fonts.length > 0
    ? template
    : { ...template, fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] };
}

async function fromForm(
  userId: string,
  body: Static<typeof ImportBody>,
  warnings: Problem[],
  stored: string[],
): Promise<TemplateDocument> {
  if (!body.assetId) {
    return failed([problem('import.invalid', 'Give the assetId of the uploaded PDF.', 'assetId')]);
  }
  const pdf = await pdfAsset(body.assetId);
  let fields: FormField[];
  try {
    fields = formFields(parsePdf(pdf.data));
  } catch (error) {
    if (!(error instanceof PdfParseError)) throw error;
    return failed([
      problem('import.not_a_pdf', `The PDF cannot be read: ${error.message}`, 'assetId'),
    ]);
  }
  if (fields.length === 0) {
    warnings.push(
      problem('import.form_empty', 'The PDF has no form fields; only its pages are kept.'),
    );
  }
  const source = pdfmeOfForm(fields, pdf.pages.length, warnings);
  return converted(
    userId,
    convertPdfme(source, { basePdf: { assetId: body.assetId, pages: pdf.pages } }),
    warnings,
    stored,
  );
}

/** Letters, digits, `_`, `.` and `-`: a data path a placeholder may become. */
const pathChar = (code: number) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 95 ||
  code === 46 ||
  code === 45;
const isPath = (text: string) =>
  text.length > 0 && text.length <= 200 && [...text].every((c) => pathChar(c.charCodeAt(0)));

/** `{{path}}` in text runs becomes a field run with the same marks; blocks are reported. */
function withFields(template: unknown, warnings: Problem[]): unknown {
  let blocks = 0;
  const split = (run: Record<string, unknown>): Record<string, unknown>[] => {
    const text = run.text as string;
    if (!text.includes('{{')) return [run];
    const { r: _, text: __, ...marks } = run;
    const out: Record<string, unknown>[] = [];
    let rest = text;
    for (;;) {
      const open = rest.indexOf('{{');
      const close = open < 0 ? -1 : rest.indexOf('}}', open + 2);
      if (close < 0) break;
      const inside = rest.slice(open + 2, close).trim();
      if (!isPath(inside)) {
        if (inside.startsWith('#') || inside.startsWith('/') || inside === 'else') blocks += 1;
        out.push({ ...run, text: rest.slice(0, close + 2) });
      } else {
        if (open > 0) out.push({ ...run, text: rest.slice(0, open) });
        out.push({ ...marks, r: 'field', path: inside });
      }
      rest = rest.slice(close + 2);
    }
    if (rest) out.push({ ...run, text: rest });
    return out;
  };
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.flatMap((item) => {
        const node = item as Record<string, unknown> | null;
        if (
          node &&
          typeof node === 'object' &&
          node.r === 'text' &&
          typeof node.text === 'string'
        ) {
          return split(node);
        }
        return [walk(item)];
      });
    }
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
  };
  const out = walk(template);
  if (blocks > 0) {
    warnings.push(
      problem(
        'import.html_blocks',
        `${blocks} {{#each}}, {{#if}} or {{else}} tags were kept as text; save it as an HTML template to keep them working.`,
      ),
    );
  }
  return out;
}

async function fromHtml(
  userId: string,
  body: Static<typeof ImportBody>,
  warnings: Problem[],
  stored: string[],
): Promise<TemplateDocument> {
  const source =
    typeof body.source === 'string'
      ? { html: body.source }
      : body.source && typeof body.source === 'object' && !Array.isArray(body.source)
        ? (body.source as Record<string, unknown>)
        : undefined;
  if (!source || typeof source.html !== 'string') {
    return failed([
      problem('import.invalid', 'source must be HTML or { html, css, ... }.', 'source'),
    ]);
  }
  let rendered: Awaited<ReturnType<typeof htmlToRender>>;
  try {
    rendered = await htmlToRender({ ...source, kind: 'html', html: source.html }, null);
  } catch (error) {
    if (!(error instanceof HtmlProblems)) throw error;
    return failed(error.problems.map((one) => ({ ...one, stage: 'import' })));
  }
  warnings.push(...rendered.warnings.map((warning) => ({ ...warning, stage: 'import' })));
  const ids = new Map<string, string>();
  for (const image of rendered.images) {
    const saved = await assetsService.add(userId, image.data, image.id);
    ids.set(image.id, saved.id);
    stored.push(saved.id);
  }
  return renamed(withFields(rendered.template, warnings) as TemplateDocument, ids);
}

/** The code of a rejected asset or font, or undefined for any other error. */
const rejectedCode = (error: unknown) =>
  (error as { details?: { code?: string } } | null)?.details?.code;

/** A bundle from another workspace or install: every file is stored again, so checked again. */
async function fromBundle(
  userId: string,
  body: Static<typeof ImportBody>,
  warnings: Problem[],
  stored: string[],
): Promise<TemplateDocument> {
  const bytes = typeof body.source === 'string' ? base64(body.source) : undefined;
  if (!bytes) {
    return failed([problem('import.invalid', 'source must be the bundle as base64.', 'source')]);
  }
  let bundle: ReturnType<typeof unpackBundle>;
  try {
    bundle = unpackBundle(bytes);
  } catch (error) {
    if (!(error instanceof BundleError)) throw error;
    return failed([problem(error.code, error.message, 'source')]);
  }
  const ids = new Map<string, string>();
  for (const item of bundle.manifest.assets) {
    const data = bundle.files.get(item.sha256) as Uint8Array;
    try {
      const saved = await assetsService.add(userId, data, item.name);
      ids.set(item.id, saved.id);
      stored.push(saved.id);
    } catch (error) {
      const reason = rejectedCode(error);
      if (!reason) throw error;
      warnings.push(
        problem('import.asset_rejected', `${item.name} could not be kept (${reason}).`, item.id),
      );
    }
  }
  for (const font of bundle.manifest.fonts) {
    const data = bundle.files.get(font.sha256) as Uint8Array;
    try {
      const face = await fontsService.upload(userId, new File([data], font.family), font.family);
      stored.push(face.id);
    } catch (error) {
      const reason = rejectedCode(error);
      if (!reason) throw error;
      warnings.push(
        problem(
          'import.font_rejected',
          `${font.family} ${font.weight} ${font.style} could not be kept (${reason}).`,
        ),
      );
    }
  }
  return renamed(bundle.template as unknown as TemplateDocument, ids);
}

export const importsService = {
  async import(
    userId: string,
    body: Static<typeof ImportBody>,
  ): Promise<Static<typeof ImportResult>> {
    const warnings: Problem[] = [];
    const stored: string[] = [];
    const template =
      body.format === 'pdfme'
        ? await fromPdfme(userId, body, warnings, stored)
        : body.format === 'html'
          ? await fromHtml(userId, body, warnings, stored)
          : body.format === 'bundle'
            ? await fromBundle(userId, body, warnings, stored)
            : await fromForm(userId, body, warnings, stored);
    const created = await templatesService.create(userId, {
      name: body.name,
      template: template as unknown as Record<string, unknown>,
    });
    return { ...created, report: { warnings, assets: [...new Set(stored)] } };
  },
};
