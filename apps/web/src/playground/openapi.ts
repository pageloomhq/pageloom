// The API playground's reading of the API's own OpenAPI document (build item 4.13b, adr/0164): the
// operations a workspace member can try, a starting body from each schema, the URL and a curl line.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Schema {
  $ref?: string;
  type?: string | string[];
  enum?: Json[];
  const?: Json;
  default?: Json;
  format?: string;
  minimum?: number;
  minLength?: number;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  description?: string;
}

export interface Parameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: Schema;
}

export interface Operation {
  id: string;
  method: string;
  path: string;
  tag: string;
  description: string;
  parameters: Parameter[];
  body: Schema | null;
}

export interface OpenApiDocument {
  paths: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, Schema> };
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/**
 * The operations to try: the `/v1` API without staff routes. Sign-in and other browser session routes
 * are left out: they are not the API developers call.
 */
export function operationsOf(doc: OpenApiDocument): Operation[] {
  const out: Operation[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    if (!path.startsWith('/v1/') || path.startsWith('/v1/admin')) continue;
    for (const method of METHODS) {
      const op = item[method] as
        | {
            tags?: string[];
            description?: string;
            summary?: string;
            parameters?: Parameter[];
            requestBody?: { content?: Record<string, { schema?: Schema }> };
          }
        | undefined;
      if (!op) continue;
      const json = op.requestBody?.content?.['application/json']?.schema;
      out.push({
        id: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        tag: op.tags?.[0] ?? 'Other',
        description: op.description ?? op.summary ?? '',
        parameters: (op.parameters ?? []).filter((p) => p.in === 'path' || p.in === 'query'),
        body: json ?? null,
      });
    }
  }
  return out.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path));
}

function resolve(schema: Schema, doc: OpenApiDocument): Schema {
  let current = schema;
  for (let i = 0; i < 10 && current.$ref; i++) {
    const name = current.$ref.replace(/^#\/components\/schemas\//, '');
    current = doc.components?.schemas?.[name] ?? {};
  }
  return current;
}

const typeOf = (schema: Schema) =>
  Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;

/** A starting value for a schema: required fields only, the first choice of each choice. */
export function exampleOf(schema: Schema | null, doc: OpenApiDocument, depth = 0): Json {
  if (!schema || depth > 8) return null;
  const s = resolve(schema, doc);
  if (s.default !== undefined) return s.default;
  if (s.const !== undefined) return s.const;
  if (s.enum?.length) return s.enum[0] as Json;
  const pick = s.anyOf ?? s.oneOf;
  if (pick?.length) {
    const first = pick.find((option) => typeOf(resolve(option, doc)) !== 'null') ?? pick[0];
    return exampleOf(first as Schema, doc, depth + 1);
  }
  if (s.allOf?.length) {
    return Object.assign(
      {},
      ...s.allOf.map((part) => {
        const value = exampleOf(part, doc, depth + 1);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      }),
    );
  }
  const type = typeOf(s) ?? (s.properties ? 'object' : undefined);
  switch (type) {
    case 'object': {
      const out: Record<string, Json> = {};
      for (const key of s.required ?? []) {
        const child = s.properties?.[key];
        out[key] = child ? exampleOf(child, doc, depth + 1) : {};
      }
      return out;
    }
    case 'array':
      return [];
    case 'integer':
    case 'number':
      return s.minimum ?? 0;
    case 'boolean':
      return false;
    case 'string':
      if (s.format === 'date-time') return new Date(0).toISOString();
      if (s.format === 'date') return '2026-01-01';
      return '';
    default:
      // No type, such as template data: an empty object to fill in.
      return {};
  }
}

/** The request URL: path parameters filled in (encoded), non-empty query parameters added. */
export function urlOf(
  path: string,
  values: Record<string, string>,
  query: Record<string, string> = {},
): string {
  const filled = path.replace(/\{([^}]+)\}/g, (_, name: string) =>
    encodeURIComponent(values[name] ?? ''),
  );
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== '') params.set(key, value);
  return params.size ? `${filled}?${params}` : filled;
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** The call as a curl command; the key is always `$PAGELOOM_API_KEY`, never a real one. */
export function curlOf(input: { method: string; url: string; body?: string | null }): string {
  const lines = [
    `curl -X ${input.method} ${quote(input.url)}`,
    `  -H 'Authorization: Bearer $PAGELOOM_API_KEY'`,
  ];
  if (input.body) {
    lines.push(`  -H 'Content-Type: application/json'`);
    lines.push(`  --data ${quote(input.body)}`);
  }
  return lines.join(' \\\n');
}
