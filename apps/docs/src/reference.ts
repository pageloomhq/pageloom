// API reference pages made from docs/api/openapi.json (ADR 0194).
import { escapeHtml, slug } from './markdown';

type Schema = Record<string, unknown>;
interface Operation {
  tags?: string[];
  summary?: string;
  description?: string;
  hide?: boolean;
  parameters?: {
    name: string;
    in: string;
    required?: boolean;
    description?: string;
    schema?: Schema;
  }[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { description?: string }>;
}
export interface OpenApi {
  paths: Record<string, Record<string, Operation>>;
  components?: { schemas?: Record<string, Schema> };
}

export interface ReferenceGroup {
  tag: string;
  id: string;
  operations: { method: string; path: string; op: Operation; id: string }[];
}

/** Tags only staff use; they are not part of the public reference. */
const HIDDEN_TAGS = new Set(['Auth: Admin']);
// `ws` is a socket route (opened with a GET upgrade); it is listed like the others.
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'ws'];

export function referenceGroups(spec: OpenApi): ReferenceGroup[] {
  const groups = new Map<string, ReferenceGroup>();
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op || op.hide) continue;
      const tag = op.tags?.[0] ?? 'Other';
      if (HIDDEN_TAGS.has(tag)) continue;
      let g = groups.get(tag);
      if (!g) {
        g = { tag, id: slug(tag), operations: [] };
        groups.set(tag, g);
      }
      g.operations.push({ method, path, op, id: slug(`${method} ${path}`) });
    }
  }
  return [...groups.values()].sort(
    (a, b) => order(a.tag) - order(b.tag) || a.tag.localeCompare(b.tag),
  );
}

const FIRST = ['Generate', 'Templates', 'HTML', 'Jobs', 'Webhooks', 'Assets', 'Fonts', 'API keys'];
function order(tag: string): number {
  const i = FIRST.indexOf(tag);
  if (i >= 0) return i;
  return tag.startsWith('Auth') ? 100 : 50;
}

function resolve(spec: OpenApi, s: Schema | undefined): Schema | undefined {
  let cur = s;
  for (let n = 0; cur && typeof cur.$ref === 'string' && n < 10; n++) {
    const name = (cur.$ref as string).split('/').pop() as string;
    cur = spec.components?.schemas?.[name];
  }
  return cur;
}

function typeOf(spec: OpenApi, s: Schema | undefined): string {
  const r = resolve(spec, s);
  if (!r) return 'any';
  if (Array.isArray(r.enum)) return r.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (r.const !== undefined) return JSON.stringify(r.const);
  const alts = (r.anyOf ?? r.oneOf) as Schema[] | undefined;
  if (alts) return [...new Set(alts.map((a) => typeOf(spec, a)))].join(' | ');
  if (r.type === 'array') return `${typeOf(spec, r.items as Schema)}[]`;
  if (typeof r.type === 'string')
    return r.type === 'string' && r.format ? `string (${r.format})` : r.type;
  if (r.properties) return 'object';
  return 'any';
}

function notes(r: Schema): string {
  const n: string[] = [];
  if (typeof r.description === 'string') n.push(r.description);
  const range = (lo: unknown, hi: unknown, unit: string) => {
    if (lo !== undefined && hi !== undefined) n.push(`${lo}–${hi}${unit}`);
    else if (lo !== undefined) n.push(`at least ${lo}${unit}`);
    else if (hi !== undefined) n.push(`at most ${hi}${unit}`);
  };
  range(r.minLength, r.maxLength, ' characters');
  range(r.minimum, r.maximum, '');
  range(r.minItems, r.maxItems, ' items');
  if (r.default !== undefined) n.push(`default ${JSON.stringify(r.default)}`);
  return joinNotes(n);
}

function joinNotes(parts: (string | undefined)[]): string {
  return parts
    .filter((p): p is string => Boolean(p))
    .reduce((acc, p) => (acc ? `${acc}${acc.endsWith('.') ? ' ' : '; '}${p}` : p), '');
}

interface Field {
  name: string;
  type: string;
  required: boolean;
  notes: string;
}

export function fields(spec: OpenApi, schema: Schema | undefined, prefix = '', depth = 0): Field[] {
  const r = resolve(spec, schema);
  if (!r || depth > 3) return [];
  const props = r.properties as Record<string, Schema> | undefined;
  if (!props) {
    const item = r.type === 'array' ? resolve(spec, r.items as Schema) : undefined;
    return item?.properties ? fields(spec, item, `${prefix}[]`, depth) : [];
  }
  const required = new Set((r.required as string[] | undefined) ?? []);
  const out: Field[] = [];
  for (const [key, value] of Object.entries(props)) {
    const name = prefix ? `${prefix}.${key}` : key;
    const v = resolve(spec, value) ?? {};
    out.push({ name, type: typeOf(spec, v), required: required.has(key), notes: notes(v) });
    out.push(...fields(spec, v, name, depth + 1));
  }
  return out;
}

function fieldTable(rows: Field[]): string {
  if (rows.length === 0) return '';
  return `<div class="table"><table><thead><tr><th>Field</th><th>Type</th><th>Notes</th></tr></thead><tbody>${rows
    .map(
      (f) =>
        `<tr><td><code>${escapeHtml(f.name)}</code>${f.required ? ' <span class="req">required</span>' : ''}</td><td><code>${escapeHtml(f.type)}</code></td><td>${escapeHtml(f.notes)}</td></tr>`,
    )
    .join('')}</tbody></table></div>`;
}

export function renderGroup(spec: OpenApi, group: ReferenceGroup): string {
  const parts = [`<h1 id="top">${escapeHtml(group.tag)}</h1>`];
  parts.push(
    `<ul class="ops">${group.operations
      .map(
        (o) =>
          `<li><a href="#${o.id}"><span class="method ${o.method}">${o.method.toUpperCase()}</span> <code>${escapeHtml(o.path)}</code></a></li>`,
      )
      .join('')}</ul>`,
  );
  for (const o of group.operations) {
    const { op } = o;
    parts.push(
      `<section class="op" aria-labelledby="${o.id}"><h2 id="${o.id}"><span class="method ${o.method}">${o.method.toUpperCase()}</span> <code>${escapeHtml(o.path)}</code></h2>`,
    );
    const text = op.description ?? op.summary;
    if (text) parts.push(`<p>${escapeHtml(text)}</p>`);
    const params = (op.parameters ?? []).map((p) => ({
      name: `${p.name} (${p.in})`,
      type: typeOf(spec, p.schema),
      required: p.required === true,
      notes: joinNotes([p.description, p.schema ? notes(resolve(spec, p.schema) ?? {}) : '']),
    }));
    if (params.length) parts.push(`<h3>Parameters</h3>${fieldTable(params)}`);
    const content = op.requestBody?.content ?? {};
    for (const [type, body] of Object.entries(content)) {
      const rows = fields(spec, body.schema);
      parts.push(`<h3>Body <code>${escapeHtml(type)}</code></h3>`);
      parts.push(
        rows.length ? fieldTable(rows) : `<p>${escapeHtml(typeOf(spec, body.schema))}</p>`,
      );
    }
    const responses = Object.entries(op.responses ?? {});
    if (responses.length) {
      parts.push(
        `<h3>Responses</h3><ul>${responses
          .map(
            ([code, r]) =>
              `<li><code>${escapeHtml(code)}</code> ${escapeHtml(r.description ?? '')}</li>`,
          )
          .join('')}</ul>`,
      );
    }
    parts.push('</section>');
  }
  return parts.join('\n');
}
