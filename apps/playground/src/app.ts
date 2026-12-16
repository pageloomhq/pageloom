/// <reference lib="dom" />
// The playground page: edit HTML, header, footer, data and options; the pages update as you type, drawn
// by `<pageloom-preview>` from layouts the worker makes; "Download PDF" prints the same options.
import type { PrintLayout, PrintOptions, PrintWarning } from '@pageloom/print';
import { definePreviewElement } from '@pageloom/print-preview';
import type { Reply, Request } from './protocol';
import { SAMPLE } from './samples';

type Field = keyof typeof SAMPLE;
const FIELDS: Field[] = ['body', 'header', 'footer', 'data', 'options'];
const STORED = 'pageloom-playground';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let next = 0;
const waiting = new Map<number, (reply: Reply) => void>();
let started: () => void = () => {};
// The worker says when it listens; a message sent before that would be lost.
const workerStarted = new Promise<void>((resolve) => {
  started = resolve;
});
worker.onmessage = ({ data }: MessageEvent<Reply | { id: -1 }>) => {
  if (data.id === -1) return started();
  waiting.get(data.id)?.(data as Reply);
  waiting.delete(data.id);
};
async function ask(kind: Request['kind'], options: PrintOptions): Promise<Reply> {
  await workerStarted;
  const id = next++;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker.postMessage({ id, kind, options } satisfies Request);
  });
}

const values: Record<Field, string> = { ...SAMPLE };
try {
  Object.assign(values, JSON.parse(localStorage.getItem(STORED) ?? '{}'));
} catch {
  // A broken saved state is replaced by the sample.
}
let shown: Field = 'body';
const editor = $<HTMLTextAreaElement>('#editor');
const status = $<HTMLElement>('#status');
const problems = $<HTMLUListElement>('#warnings');

definePreviewElement();
const preview = $<HTMLElement & { layout?: PrintLayout }>('pageloom-preview');

/** The print options the editors give; a JSON error names its editor. */
export function currentOptions(): PrintOptions {
  const json = (field: Field) => {
    const text = values[field].trim();
    if (text === '') return {};
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error(`${field}: ${(error as Error).message}`);
    }
  };
  const options = json('options') as PrintOptions;
  const data = json('data');
  return {
    ...options,
    html: values.body,
    ...(values.header.trim() && { header: { ...options.header, html: values.header } }),
    ...(values.footer.trim() && { footer: { ...options.footer, html: values.footer } }),
    ...(Object.keys(data).length > 0 && { data }),
  };
}

function showWarnings(warnings: readonly PrintWarning[]) {
  problems.replaceChildren(
    ...warnings.map(({ code, message }) => {
      const item = document.createElement('li');
      item.textContent = `${code}: ${message}`;
      return item;
    }),
  );
}

let drawn = 0;
let rendered: () => void = () => {};
const firstRender = new Promise<void>((resolve) => {
  rendered = resolve;
});
preview.addEventListener('rendered', () => rendered());

async function refresh() {
  const asked = ++drawn;
  let options: PrintOptions;
  try {
    options = currentOptions();
  } catch (error) {
    status.textContent = (error as Error).message;
    status.dataset.state = 'error';
    return;
  }
  status.textContent = 'Laying out…';
  status.dataset.state = 'busy';
  const reply = await ask('layout', options);
  if (asked !== drawn) return;
  if (!reply.ok) {
    status.textContent = `${reply.error.code}: ${reply.error.message}`;
    status.dataset.state = 'error';
    return;
  }
  if (reply.kind !== 'layout') return;
  const { layout, ms } = reply;
  preview.layout = layout;
  const pages = layout.pages.length;
  status.textContent = `${pages} ${pages === 1 ? 'page' : 'pages'} · ${Math.round(ms)} ms`;
  status.dataset.state = 'ok';
  showWarnings(layout.warnings);
}

let timer: ReturnType<typeof setTimeout> | undefined;
function edited() {
  values[shown] = editor.value;
  localStorage.setItem(STORED, JSON.stringify(values));
  clearTimeout(timer);
  timer = setTimeout(refresh, 250);
}

function show(field: Field) {
  shown = field;
  editor.value = values[field];
  for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-field]')) {
    tab.setAttribute('aria-selected', String(tab.dataset.field === field));
  }
  editor.focus();
}

/** Prints the current options; resolves with the hash once the download has started. */
export async function downloadPdf(): Promise<{ hash: string; bytes: number }> {
  const reply = await ask('print', currentOptions());
  if (!reply.ok) throw new Error(`${reply.error.code}: ${reply.error.message}`);
  if (reply.kind !== 'print') throw new Error('unexpected reply');
  const url = URL.createObjectURL(new Blob([reply.pdf.slice()], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pageloom-playground.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { hash: reply.hash, bytes: reply.pdf.length };
}

for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-field]')) {
  tab.addEventListener('click', () => show(tab.dataset.field as Field));
}
editor.addEventListener('input', edited);
$<HTMLButtonElement>('#download').addEventListener('click', () => {
  downloadPdf().catch((error) => {
    status.textContent = (error as Error).message;
    status.dataset.state = 'error';
  });
});
$<HTMLButtonElement>('#reset').addEventListener('click', () => {
  Object.assign(values, SAMPLE);
  localStorage.removeItem(STORED);
  show(shown);
  void refresh();
});
$<HTMLInputElement>('#zoom').addEventListener('input', (event) => {
  preview.setAttribute('zoom', (event.target as HTMLInputElement).value);
});
for (const field of FIELDS) values[field] ??= SAMPLE[field];
show('body');
void refresh();

// For the playground check and the curious.
Object.assign(window, {
  playground: { rendered: firstRender, options: currentOptions, downloadPdf },
});
