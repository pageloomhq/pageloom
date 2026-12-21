import { PageloomConnectionError, PageloomError } from './errors';
import type {
  Asset,
  AssetPage,
  Credits,
  Deployment,
  Environment,
  FontFace,
  FontFamily,
  HtmlValidation,
  ImportResult,
  Job,
  LibraryFamily,
  NewJob,
  Pdf,
  PdfOptions,
  Pin,
  Problem,
  Regression,
  StarterDetail,
  StarterSummary,
  TemplateDetail,
  TemplateJson,
  TemplateSummary,
  UsageEntry,
  Validation,
  VersionDetail,
  VersionSummary,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEventType,
} from './types';

export interface PageloomOptions {
  /** An API key: `sk_live_...`, or `sk_test_...` for free test documents marked TEST. */
  apiKey: string;
  /** The workspace the key belongs to. */
  workspaceId: string;
  /** Where the API is, such as `https://api.example.com` (no `/v1`). */
  baseUrl: string;
  /** Tries after the first for network failures, 429 and 502-504. Default 2. */
  maxRetries?: number;
  /** Per try, in milliseconds. Default 120000. */
  timeoutMs?: number;
  /** Another `fetch`, for tests or proxies. */
  fetch?: typeof fetch;
}

/** Options every call takes. */
export interface CallOptions {
  /** Cancels the call. */
  signal?: AbortSignal;
  /**
   * Sent as `Idempotency-Key` on POST: the same key never runs or charges twice. A random key is
   * made when none is given, so the SDK's own retries are safe.
   */
  idempotencyKey?: string;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Query = Record<string, string | number | boolean | undefined>;

interface Request extends CallOptions {
  query?: Query;
  json?: unknown;
  form?: FormData;
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);
const enc = encodeURIComponent;

/** A file to upload: bytes, or a Blob/File. */
export type Upload = Blob | Uint8Array | ArrayBuffer;

function blobOf(file: Upload, type = 'application/octet-stream'): Blob {
  if (file instanceof Blob) return file;
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(file);
  // A copy into a plain ArrayBuffer: Blob refuses views of shared memory in some runtimes.
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type });
}

/** `attachment; filename="x.pdf"` -> `x.pdf`. */
function fileNameOf(disposition: string | null): string | null {
  const match = disposition?.match(/filename="([^"]*)"/);
  return match ? (match[1] ?? null) : null;
}

function warningsOf(header: string | null): Problem[] {
  if (!header) return [];
  try {
    const list = JSON.parse(decodeURIComponent(header));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        fail(signal.reason);
      },
      { once: true },
    );
  });

function newKey(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * The Pageloom API client.
 *
 * ```ts
 * const pageloom = new Pageloom({ apiKey, workspaceId, baseUrl });
 * const pdf = await pageloom.templates.generate(templateId, { environment: 'production', data });
 * ```
 */
export class Pageloom {
  readonly templates: Templates;
  readonly html: Html;
  readonly jobs: Jobs;
  readonly assets: Assets;
  readonly fonts: Fonts;
  readonly credits: CreditsApi;
  readonly webhooks: Webhooks;

  readonly #options: Required<Omit<PageloomOptions, 'fetch'>> & { fetch: typeof fetch };

  constructor(options: PageloomOptions) {
    if (!options.apiKey) throw new TypeError('Pageloom: apiKey is required');
    if (!options.workspaceId) throw new TypeError('Pageloom: workspaceId is required');
    if (!options.baseUrl) throw new TypeError('Pageloom: baseUrl is required');
    this.#options = {
      apiKey: options.apiKey,
      workspaceId: options.workspaceId,
      baseUrl: options.baseUrl.replace(/\/+$/, ''),
      maxRetries: options.maxRetries ?? 2,
      timeoutMs: options.timeoutMs ?? 120_000,
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    };
    this.templates = new Templates(this);
    this.html = new Html(this);
    this.jobs = new Jobs(this);
    this.assets = new Assets(this);
    this.fonts = new Fonts(this);
    this.credits = new CreditsApi(this);
    this.webhooks = new Webhooks(this);
  }

  /** `/v1/workspaces/<id>` + `path`. */
  workspacePath(path: string): string {
    return `/v1/workspaces/${enc(this.#options.workspaceId)}${path}`;
  }

  /** Sends a request and returns the raw answer when it is 2xx; throws `PageloomError` otherwise. */
  async send(method: Method, path: string, request: Request = {}): Promise<Response> {
    const o = this.#options;
    const url = new URL(o.baseUrl + path);
    for (const [k, v] of Object.entries(request.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { authorization: `Bearer ${o.apiKey}` };
    let body: string | FormData | undefined;
    if (request.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(request.json);
    } else if (request.form) body = request.form;
    if (method === 'POST') headers['idempotency-key'] = request.idempotencyKey ?? newKey();
    // A POST retries safely under its Idempotency-Key; PUT and PATCH carry revisions and do not.
    const retries = method === 'PUT' || method === 'PATCH' ? 0 : o.maxRetries;

    for (let attempt = 0; ; attempt++) {
      const timeout = new AbortController();
      const timer = setTimeout(
        () => timeout.abort(new Error(`timed out after ${o.timeoutMs} ms`)),
        o.timeoutMs,
      );
      const stop = () => timeout.abort(request.signal?.reason);
      request.signal?.addEventListener('abort', stop, { once: true });
      let response: Response;
      try {
        response = await o.fetch(url, {
          method,
          headers,
          body: body ?? null,
          signal: timeout.signal,
        });
      } catch (failure) {
        if (request.signal?.aborted) throw failure;
        if (attempt >= retries) {
          throw new PageloomConnectionError(
            `${method} ${url.pathname} failed: ${failure instanceof Error ? failure.message : String(failure)}`,
            failure,
          );
        }
        await sleep(this.#backoff(attempt, null), request.signal);
        continue;
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', stop);
      }
      if (response.ok) return response;
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {}
      // The same key is still running (409 IDEMPOTENCY_IN_PROGRESS): its answer comes shortly.
      const busy = (parsed as { code?: unknown } | null)?.code === 'IDEMPOTENCY_IN_PROGRESS';
      if ((RETRY_STATUS.has(response.status) || busy) && attempt < retries) {
        await sleep(this.#backoff(attempt, response.headers.get('retry-after')), request.signal);
        continue;
      }
      throw new PageloomError(response.status, parsed, response.headers.get('x-request-id'));
    }
  }

  /** Sends a request and parses the JSON answer (undefined for 204). */
  async call<T>(method: Method, path: string, request: Request = {}): Promise<T> {
    const response = await this.send(method, path, request);
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** Reads a PDF answer. */
  async pdf(response: Response): Promise<Pdf> {
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      fileName: fileNameOf(response.headers.get('content-disposition')),
      warnings: warningsOf(response.headers.get('x-pageloom-warnings')),
      requestId: response.headers.get('x-request-id'),
    };
  }

  /** Downloads a signed link (a finished job's `url`); no key is sent. */
  async download(url: string, options: CallOptions = {}): Promise<Uint8Array> {
    // Without S3 the server's own storage answers, under a path of the API.
    const response = await this.#options.fetch(new URL(url, this.#options.baseUrl), {
      signal: options.signal ?? null,
    });
    if (!response.ok) {
      throw new PageloomError(response.status, await response.text(), null);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  #backoff(attempt: number, retryAfter: string | null): number {
    const seconds = retryAfter === null ? Number.NaN : Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 60) * 1000;
    const base = Math.min(8000, 500 * 2 ** attempt);
    return base / 2 + Math.random() * (base / 2);
  }
}

class Part {
  constructor(protected readonly client: Pageloom) {}
  protected path(path: string): string {
    return this.client.workspacePath(path);
  }
}

export interface GenerateInput extends Pin {
  /** The data JSON the template is filled with. */
  data: unknown;
  fileName?: string;
  pdf?: PdfOptions;
  /** The language to show the template in, such as `de` or `pt-BR`; else its `languageFrom` field. */
  language?: string;
}

export interface ValidateInput extends Pin {
  data: unknown;
  /** Also lay out and paginate, without a PDF. */
  layout?: boolean;
  language?: string;
}

export interface ImportInput {
  name: string;
  format: 'pdfme' | 'html' | 'pdf-form' | 'bundle';
  /** The pdfme template, the HTML document or text, or a bundle as base64 (`importBundle`). */
  source?: unknown;
  /** A PDF asset: pdfme's base PDF, or the fillable PDF. */
  assetId?: string;
}

class Templates extends Part {
  /**
   * Last changed first; `folder` includes the folders inside it, `q` matches part of the name. The
   * API answers 200 at a time with an `X-Next-Cursor` header; every page is read here.
   */
  async list(
    query: { q?: string; folder?: string; tag?: string } = {},
    options: CallOptions = {},
  ): Promise<TemplateSummary[]> {
    const out: TemplateSummary[] = [];
    let cursor: string | null = null;
    do {
      const response = await this.client.send('GET', this.path('/templates'), {
        ...options,
        query: { ...query, ...(cursor && { cursor }) },
      });
      out.push(...((await response.json()) as TemplateSummary[]));
      cursor = response.headers.get('x-next-cursor');
    } while (cursor);
    return out;
  }

  get(templateId: string, options: CallOptions = {}): Promise<TemplateDetail> {
    return this.client.call('GET', this.path(`/templates/${enc(templateId)}`), options);
  }

  /** The starter templates a new template can begin from (adr/0163). */
  starters(options: CallOptions = {}): Promise<StarterSummary[]> {
    return this.client.call('GET', '/v1/starters', options);
  }

  /** One starter with its template, data schema and sample data. */
  starter(starterId: string, options: CallOptions = {}): Promise<StarterDetail> {
    return this.client.call('GET', `/v1/starters/${enc(starterId)}`, options);
  }

  /** A blank template, the one given, or a copy of a starter (`starter`, from `starters()`). */
  create(
    input: {
      name: string;
      template?: TemplateJson;
      starter?: string;
      folder?: string;
      tags?: string[];
    },
    options: CallOptions = {},
  ): Promise<TemplateDetail> {
    return this.client.call('POST', this.path('/templates'), { ...options, json: input });
  }

  /** Renames, moves to another folder or changes the tags. */
  update(
    templateId: string,
    input: { name?: string; folder?: string; tags?: string[] },
    options: CallOptions = {},
  ): Promise<TemplateSummary> {
    return this.client.call('PATCH', this.path(`/templates/${enc(templateId)}`), {
      ...options,
      json: input,
    });
  }

  /** Saves the draft; `revision` is the one you started from (409 `DRAFT_CHANGED` otherwise). */
  saveDraft(
    templateId: string,
    input: { template: TemplateJson; revision: number },
    options: CallOptions = {},
  ): Promise<{ revision: number; warnings: TemplateDetail['warnings'] }> {
    return this.client.call('PUT', this.path(`/templates/${enc(templateId)}/draft`), {
      ...options,
      json: input,
    });
  }

  /**
   * Makes a new immutable version from the draft. A data schema change that may refuse data the latest
   * version accepts is a 409 `SCHEMA_BREAKING` unless `acceptBreaking` (see `regression`).
   */
  publish(
    templateId: string,
    { acceptBreaking, ...options }: CallOptions & { acceptBreaking?: boolean } = {},
  ): Promise<VersionSummary> {
    return this.client.call('POST', this.path(`/templates/${enc(templateId)}/publish`), {
      ...options,
      ...(acceptBreaking !== undefined && { json: { acceptBreaking } }),
    });
  }

  /**
   * Lays the draft's sample data sets out with the latest (or `against`) published version and with the
   * draft: pages that changed, warnings, breaking schema changes and engine notes. Free.
   */
  regression(
    templateId: string,
    input: { against?: number } = {},
    options: CallOptions = {},
  ): Promise<Regression> {
    return this.client.call('POST', this.path(`/templates/${enc(templateId)}/regression`), {
      ...options,
      json: input,
    });
  }

  /** Newest first; every page of the API's answer (200 at a time, `X-Next-Cursor`). */
  async versions(templateId: string, options: CallOptions = {}): Promise<VersionSummary[]> {
    const out: VersionSummary[] = [];
    let cursor: string | null = null;
    do {
      const response = await this.client.send(
        'GET',
        this.path(`/templates/${enc(templateId)}/versions`),
        { ...options, query: cursor ? { cursor } : {} },
      );
      out.push(...((await response.json()) as VersionSummary[]));
      cursor = response.headers.get('x-next-cursor');
    } while (cursor);
    return out;
  }

  version(templateId: string, number: number, options: CallOptions = {}): Promise<VersionDetail> {
    return this.client.call(
      'GET',
      this.path(`/templates/${enc(templateId)}/versions/${number}`),
      options,
    );
  }

  deployments(templateId: string, options: CallOptions = {}): Promise<Deployment[]> {
    return this.client.call('GET', this.path(`/templates/${enc(templateId)}/deployments`), options);
  }

  deploy(
    templateId: string,
    environment: Environment,
    version: number,
    options: CallOptions = {},
  ): Promise<Deployment> {
    return this.client.call(
      'PUT',
      this.path(`/templates/${enc(templateId)}/environments/${environment}`),
      { ...options, json: { version } },
    );
  }

  rollback(
    templateId: string,
    environment: Environment,
    options: CallOptions = {},
  ): Promise<Deployment> {
    return this.client.call(
      'POST',
      this.path(`/templates/${enc(templateId)}/environments/${environment}/rollback`),
      options,
    );
  }

  /** The version an environment or number points to. */
  resolve(templateId: string, pin: Pin, options: CallOptions = {}): Promise<VersionDetail> {
    return this.client.call('GET', this.path(`/templates/${enc(templateId)}/resolve`), {
      ...options,
      query: { environment: pin.environment, version: pin.version },
    });
  }

  /** A free dry run: data problems, and with `layout` the page count. */
  validate(
    templateId: string,
    input: ValidateInput,
    options: CallOptions = {},
  ): Promise<Validation> {
    return this.client.call('POST', this.path(`/templates/${enc(templateId)}/validate`), {
      ...options,
      json: input,
    });
  }

  /** One PDF now. Data problems throw `PageloomError` with code `DATA_INVALID` and `details.errors`. */
  async generate(
    templateId: string,
    input: GenerateInput,
    options: CallOptions = {},
  ): Promise<Pdf> {
    const response = await this.client.send(
      'POST',
      this.path(`/templates/${enc(templateId)}/generate`),
      { ...options, json: input },
    );
    return this.client.pdf(response);
  }

  /** A new template from pdfme, HTML or a fillable PDF; `report` lists what was approximated. */
  import(input: ImportInput, options: CallOptions = {}): Promise<ImportResult> {
    return this.client.call('POST', this.path('/templates/import'), { ...options, json: input });
  }

  /** The template (the draft, or a published `version`) as a zip bundle with its files. */
  async export(
    templateId: string,
    input: { version?: number } = {},
    options: CallOptions = {},
  ): Promise<Uint8Array> {
    const response = await this.client.send(
      'GET',
      this.path(`/templates/${enc(templateId)}/export`),
      { ...options, ...(input.version !== undefined && { query: { version: input.version } }) },
    );
    return new Uint8Array(await response.arrayBuffer());
  }

  /** A new template from a bundle `export` made, here or in another workspace or install. */
  importBundle(name: string, bundle: Uint8Array, options: CallOptions = {}): Promise<ImportResult> {
    return this.import({ name, format: 'bundle', source: toBase64(bundle) }, options);
  }
}

/** Base64 without Buffer, so the client runs in browsers too. */
function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

/** An HTML document: `html` plus `css`, `page`, `header`, `footer` and the other print options. */
export type HtmlDocument = { html: string } & Record<string, unknown>;

class Html extends Part {
  /** HTML to PDF with the native renderer; `{{}}` placeholders are filled from `data`. */
  async render(
    input: { document: HtmlDocument; data?: unknown; fileName?: string; pdf?: PdfOptions },
    options: CallOptions = {},
  ): Promise<Pdf> {
    const response = await this.client.send('POST', this.path('/html/render'), {
      ...options,
      json: input,
    });
    return this.client.pdf(response);
  }

  validate(
    input: { document: HtmlDocument; data?: unknown; layout?: boolean },
    options: CallOptions = {},
  ): Promise<HtmlValidation> {
    return this.client.call('POST', this.path('/html/validate'), { ...options, json: input });
  }
}

export interface WaitOptions extends CallOptions {
  /** Between checks, in milliseconds. Default 1000, growing to 5000. */
  intervalMs?: number;
  /** Give up after this long. Default 10 minutes. */
  timeoutMs?: number;
}

class Jobs extends Part {
  /** Many documents at once: a zip of PDFs or one merged PDF. */
  create(input: NewJob, options: CallOptions = {}): Promise<Job> {
    return this.client.call('POST', this.path('/jobs'), { ...options, json: input });
  }

  get(jobId: string, options: CallOptions = {}): Promise<Job> {
    return this.client.call('GET', this.path(`/jobs/${enc(jobId)}`), options);
  }

  list(options: CallOptions = {}): Promise<Job[]> {
    return this.client.call('GET', this.path('/jobs'), options);
  }

  /** Checks until the job succeeded or failed; returns it either way. */
  async wait(jobId: string, options: WaitOptions = {}): Promise<Job> {
    const until = Date.now() + (options.timeoutMs ?? 600_000);
    let interval = options.intervalMs ?? 1000;
    for (;;) {
      const job = await this.get(jobId, options);
      if (job.status === 'succeeded' || job.status === 'failed') return job;
      if (Date.now() + interval > until) {
        throw new PageloomConnectionError(`job ${jobId} is still ${job.status}`, null);
      }
      await sleep(interval, options.signal);
      interval = Math.min(5000, Math.round(interval * 1.5));
    }
  }

  /** The finished file of a job that succeeded. */
  async download(job: Job | string, options: CallOptions = {}): Promise<Uint8Array> {
    const fresh =
      typeof job === 'string' || !job.url
        ? await this.get(typeof job === 'string' ? job : job.id, options)
        : job;
    if (!fresh.url)
      throw new PageloomError(
        409,
        { code: 'JOB_NOT_READY', message: `job is ${fresh.status}` },
        null,
      );
    return this.client.download(fresh.url, options);
  }
}

class Assets extends Part {
  /** Uploads an image (JPEG, PNG, WebP, AVIF, TIFF, BMP, GIF, SVG) or a PDF for backgrounds. */
  upload(file: Upload, input: { name?: string } = {}, options: CallOptions = {}): Promise<Asset> {
    const form = new FormData();
    form.set('file', blobOf(file), input.name ?? 'upload');
    if (input.name) form.set('name', input.name);
    return this.client.call('POST', this.path('/assets'), { ...options, form });
  }

  /** Copies an image from an https link once. */
  import(url: string, input: { name?: string } = {}, options: CallOptions = {}): Promise<Asset> {
    return this.client.call('POST', this.path('/assets/import'), {
      ...options,
      json: { url, ...input },
    });
  }

  list(
    query: { q?: string; before?: string | undefined; limit?: number } = {},
    options: CallOptions = {},
  ): Promise<AssetPage> {
    return this.client.call('GET', this.path('/assets'), { ...options, query });
  }

  /** Every asset, page by page. */
  async *all(query: { q?: string } = {}, options: CallOptions = {}): AsyncGenerator<Asset> {
    let before: string | undefined;
    do {
      const page = await this.list({ ...query, before, limit: 100 }, options);
      yield* page.assets;
      before = page.next ?? undefined;
    } while (before);
  }

  get(assetId: string, options: CallOptions = {}): Promise<Asset> {
    return this.client.call('GET', this.path(`/assets/${enc(assetId)}`), options);
  }

  delete(assetId: string, options: CallOptions = {}): Promise<void> {
    return this.client.call('DELETE', this.path(`/assets/${enc(assetId)}`), options);
  }

  async content(
    assetId: string,
    variant: 'original' | 'normalized' | 'thumb' = 'normalized',
    options: CallOptions = {},
  ): Promise<Uint8Array> {
    const response = await this.client.send('GET', this.path(`/assets/${enc(assetId)}/content`), {
      ...options,
      query: { variant },
    });
    return new Uint8Array(await response.arrayBuffer());
  }
}

class Fonts extends Part {
  async list(options: CallOptions = {}): Promise<FontFamily[]> {
    const answer = await this.client.call<{ families: FontFamily[] }>(
      'GET',
      this.path('/fonts'),
      options,
    );
    return answer.families;
  }

  /** Uploads a TTF, OTF, WOFF or WOFF2 face; `family` defaults to the family the file names. */
  upload(
    file: Upload,
    input: { family?: string; fileName?: string } = {},
    options: CallOptions = {},
  ): Promise<FontFace> {
    const form = new FormData();
    form.set('file', blobOf(file, 'font/ttf'), input.fileName ?? 'font.ttf');
    if (input.family) form.set('family', input.family);
    return this.client.call('POST', this.path('/fonts'), { ...options, form });
  }

  /** Searches the Google Fonts library (when the server has it set up). */
  library(
    query: {
      q?: string;
      category?: string;
      script?: string;
      sort?: 'popularity' | 'alpha';
      offset?: number;
      limit?: number;
    } = {},
    options: CallOptions = {},
  ): Promise<{ families: LibraryFamily[]; total: number }> {
    return this.client.call('GET', this.path('/fonts/library'), { ...options, query });
  }

  /** Copies a Google Fonts family (or some of its faces, such as `700italic`) into the workspace. */
  addFromLibrary(
    input: { family: string; styles?: string[] },
    options: CallOptions = {},
  ): Promise<FontFamily> {
    return this.client.call('POST', this.path('/fonts/library'), { ...options, json: input });
  }

  delete(fontId: string, options: CallOptions = {}): Promise<void> {
    return this.client.call('DELETE', this.path(`/fonts/${enc(fontId)}`), options);
  }
}

class CreditsApi extends Part {
  /** Balance, plan and the latest ledger entries. */
  get(options: CallOptions = {}): Promise<Credits> {
    return this.client.call('GET', this.path('/credits'), options);
  }

  usage(options: CallOptions = {}): Promise<UsageEntry[]> {
    return this.client.call('GET', this.path('/usage'), options);
  }
}

class Webhooks extends Part {
  /** The answer carries the signing `secret`, shown only here and on rotation. */
  create(
    input: { url: string; description?: string; events?: WebhookEventType[] },
    options: CallOptions = {},
  ): Promise<WebhookEndpoint & { secret: string }> {
    return this.client.call('POST', this.path('/webhooks'), { ...options, json: input });
  }

  list(options: CallOptions = {}): Promise<WebhookEndpoint[]> {
    return this.client.call('GET', this.path('/webhooks'), options);
  }

  get(endpointId: string, options: CallOptions = {}): Promise<WebhookEndpoint> {
    return this.client.call('GET', this.path(`/webhooks/${enc(endpointId)}`), options);
  }

  update(
    endpointId: string,
    input: {
      url?: string;
      description?: string | null;
      events?: WebhookEventType[];
      status?: 'active' | 'paused';
    },
    options: CallOptions = {},
  ): Promise<WebhookEndpoint> {
    return this.client.call('PATCH', this.path(`/webhooks/${enc(endpointId)}`), {
      ...options,
      json: input,
    });
  }

  delete(endpointId: string, options: CallOptions = {}): Promise<void> {
    return this.client.call('DELETE', this.path(`/webhooks/${enc(endpointId)}`), options);
  }

  /** A new secret; the old one keeps signing for a while so receivers can switch. */
  rotateSecret(
    endpointId: string,
    options: CallOptions = {},
  ): Promise<WebhookEndpoint & { secret: string }> {
    return this.client.call(
      'POST',
      this.path(`/webhooks/${enc(endpointId)}/rotate-secret`),
      options,
    );
  }

  /** Sends a `webhook.test` event. */
  test(endpointId: string, options: CallOptions = {}): Promise<{ eventId: string }> {
    return this.client.call('POST', this.path(`/webhooks/${enc(endpointId)}/test`), options);
  }

  deliveries(endpointId: string, options: CallOptions = {}): Promise<WebhookDelivery[]> {
    return this.client.call('GET', this.path(`/webhooks/${enc(endpointId)}/deliveries`), options);
  }

  replay(
    endpointId: string,
    deliveryId: string,
    options: CallOptions = {},
  ): Promise<{ deliveryId: string; eventId: string }> {
    return this.client.call(
      'POST',
      this.path(`/webhooks/${enc(endpointId)}/deliveries/${enc(deliveryId)}/replay`),
      options,
    );
  }
}
