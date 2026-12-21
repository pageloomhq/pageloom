// Small editors over the page text (docs/specs/rich-text-editor.md, sections 4 and 8; milestone E3): the
// `/` command menu, the field picker after two opening braces, the link editor (Ctrl+K) with its card,
// and the inline formula editor. Each change is one command, so one undo step.
import {
  type Block,
  type DataSchemaNode,
  deleteText,
  insertBlock,
  insertField,
  insertInline,
  insertText,
  type JsonValue,
  linkAt,
  type Run,
  replaceInline,
  setRuby,
  setRunMarks,
  setTextStyle,
  type TemplateDocument,
  toggleList,
  walkTemplate,
} from '@pageloom/core';
import { Button, cn, Input } from '@pageloom/ui';
import { ExternalLink, Pencil, Unlink } from 'lucide-react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { t } from '../i18n';
import { announce } from './a11y';
import { BLOCK_KINDS, newId } from './catalog';
import { withCodeFont } from './code-font';
import type { FormulaValue } from './formula-editor';
import { CSS_PX_PER_PT } from './geometry';
import { enterRunningHere } from './running';
import { type Popup, useEditor } from './store';
import { insertTableAtCaret } from './tables';
import { caretBox } from './text-index';
import { collapsed, displayOf, ordered, runsOf, subscribeIndex, textIndex } from './typing';

/** Keys an open popup takes before the text does (arrows, Enter, Escape). */
let popupKeys: ((event: KeyboardEvent) => boolean) | null = null;
export const popupKey = (event: KeyboardEvent) => popupKeys?.(event) ?? false;

/** Colour and underline links get, as word processors give them. */
export const LINK_LOOK = { color: '#1155cc', underline: true } as const;

const modelText = (runs: readonly Run[]) =>
  runs.map((run) => (run.r === 'text' ? run.text : '\uFFFC')).join('');

/** Where a model offset is on screen, in viewport pixels, or null if it is not laid out. */
function caretPoint(block: string, offset: number) {
  const { template, zoom } = useEditor.getState();
  if (!template) return null;
  const box = caretBox(textIndex(), block, displayOf(template, { block, offset }));
  const page = box && document.querySelector<HTMLElement>(`[data-page="${box.page}"]`);
  if (!box || !page) return null;
  const rect = page.getBoundingClientRect();
  const scale = zoom * CSS_PX_PER_PT;
  return { x: rect.left + box.x * scale, y: rect.top + (box.y + box.height) * scale };
}

function Floating({
  at,
  label,
  children,
  width = 224,
}: {
  at: { block: string; offset: number };
  label: string;
  children: ReactNode;
  /** About how wide the popup is, in CSS pixels, so it stays inside the window. */
  width?: number;
}) {
  const [point, setPoint] = useState(() => caretPoint(at.block, at.offset));
  const version = useEditor((state) => state.version);
  useLayoutEffect(() => {
    setPoint(caretPoint(at.block, at.offset));
    void version;
    // The text may not be laid out yet: place it again when the layout arrives.
    return subscribeIndex(() => setPoint(caretPoint(at.block, at.offset)));
  }, [at.block, at.offset, version]);
  if (!point) return null;
  return (
    <div
      role="dialog"
      aria-label={label}
      data-editor-popup
      className="fixed z-50 min-w-56 rounded-md border bg-surface p-1 text-fg shadow-md"
      style={{
        left: Math.max(8, Math.min(point.x, window.innerWidth - width - 8)),
        top: point.y + 4,
      }}
    >
      {children}
    </div>
  );
}

/** Back to the page text after a popup that took the focus. */
const backToText = () =>
  document.querySelector<HTMLElement>('[data-editor-input]')?.focus({ preventScroll: true });

function apply(
  change: (t: TemplateDocument) => TemplateDocument,
  caret: { block: string; offset: number },
) {
  const { run, setText, setPopup } = useEditor.getState();
  setPopup(null);
  if (run(change)) setText({ anchor: caret, focus: caret }, false, true);
  backToText();
}

/** A list the arrow keys move through and Enter picks from, while typing goes on in the text. */
function useListKeys<T>(items: readonly T[], choose: (item: T) => void) {
  const [active, setActive] = useState(0);
  const at = Math.min(active, Math.max(0, items.length - 1));
  const latest = useRef({ items, at, choose });
  latest.current = { items, at, choose };
  useEffect(() => {
    popupKeys = (event) => {
      const { items, at, choose } = latest.current;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((at + step + items.length) % Math.max(1, items.length));
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = items[at];
        if (!item) return false;
        choose(item);
        return true;
      }
      if (event.key === 'Escape') {
        useEditor.getState().setPopup(null);
        return true;
      }
      return false;
    };
    return () => {
      popupKeys = null;
    };
  }, []);
  return { active: at, setActive };
}

/** The text typed after the popup's trigger, or null once the trigger is gone (the popup closes). */
function useQueryText(block: string, from: number, trigger: string) {
  const template = useEditor((state) => state.template);
  const text = useEditor((state) => state.text);
  if (!template || !text || !collapsed(text) || text.focus.block !== block) return null;
  const all = modelText(runsOf(template, block) ?? []);
  if (
    all.slice(from, from + trigger.length) !== trigger ||
    text.focus.offset < from + trigger.length
  ) {
    return null;
  }
  return all.slice(from + trigger.length, text.focus.offset);
}

// ---- The `/` menu ----

interface Command {
  label: string;
  hint?: string;
  keywords: string;
  run(block: string, from: number, to: number): void;
}

/** Removes the typed `/query`, then applies a change to the block. */
const onBlock =
  (change: (t: TemplateDocument, id: string) => TemplateDocument) =>
  (block: string, from: number, to: number) =>
    apply((t) => change(deleteText(t, { target: { block }, from, to }), block), {
      block,
      offset: from,
    });

/** Puts a block before the paragraph the menu was typed in, which stays for the text that follows. */
const addBefore = (kind: string) => (block: string, from: number, to: number) => {
  const found = BLOCK_KINDS.find((k) => k.id === kind);
  if (!found?.create) return;
  apply(
    (t) => {
      const deleted = deleteText(t, { target: { block }, from, to });
      // A code block brings the mono font with it (adr/0230).
      const { template: next, block: made } = withCodeFont(
        deleted,
        found.create?.(newId(deleted)) as Block,
      );
      return insertBlock(next, { block: made, at: { before: block } });
    },
    { block, offset: from },
  );
};

const COMMANDS: Command[] = [
  {
    label: t('ed.popups.text', 'Text'),
    keywords: 'normal paragraph',
    run: onBlock((t, id) => setTextStyle(t, { ids: [id], style: 'Normal' })),
  },
  {
    label: t('ed.popups.heading1', 'Heading 1'),
    hint: '#',
    keywords: 'h1 title',
    run: onBlock((t, id) => setTextStyle(t, { ids: [id], style: 'Heading 1' })),
  },
  {
    label: t('ed.popups.heading2', 'Heading 2'),
    hint: '##',
    keywords: 'h2 subtitle',
    run: onBlock((t, id) => setTextStyle(t, { ids: [id], style: 'Heading 2' })),
  },
  {
    label: t('ed.popups.heading3', 'Heading 3'),
    hint: '###',
    keywords: 'h3',
    run: onBlock((t, id) => setTextStyle(t, { ids: [id], style: 'Heading 3' })),
  },
  {
    label: t('ed.popups.bulletedList', 'Bulleted list'),
    hint: '-',
    keywords: 'bullet unordered ul',
    run: onBlock((t, id) => toggleList(t, { ids: [id], kind: 'bullet' })),
  },
  {
    label: t('ed.popups.numberedList', 'Numbered list'),
    hint: '1.',
    keywords: 'number ordered ol',
    run: onBlock((t, id) => toggleList(t, { ids: [id], kind: 'number' })),
  },
  {
    label: t('ed.popups.checklist', 'Checklist'),
    hint: '[]',
    keywords: 'check todo task',
    run: onBlock((t, id) => toggleList(t, { ids: [id], kind: 'check' })),
  },
  {
    label: t('ed.popups.quote', 'Quote'),
    hint: '>',
    keywords: 'blockquote citation',
    run: onBlock((t, id) => setTextStyle(t, { ids: [id], style: 'Quote' })),
  },
  {
    label: t('ed.popups.formula', 'Formula'),
    keywords: 'math equation latex chemistry',
    run: (block, from, to) => {
      apply((t) => deleteText(t, { target: { block }, from, to }), { block, offset: from });
      useEditor
        .getState()
        .setPopup({ kind: 'formula', block, at: from, latex: '', replace: false });
    },
  },
  {
    label: t('ed.popups.dataField', 'Data field'),
    hint: '{{',
    keywords: 'field data variable placeholder',
    run: (block, from, to) => {
      apply((t) => deleteText(t, { target: { block }, from, to }), { block, offset: from });
      useEditor.getState().setPopup({ kind: 'field', block, from, replace: false });
    },
  },
  {
    label: t('ed.popups.table', 'Table'),
    keywords: 'grid',
    // A 3 by 3 table before the paragraph, with the caret in its first cell.
    run: (block, from, to) => {
      apply((t) => deleteText(t, { target: { block }, from, to }), { block, offset: from });
      insertTableAtCaret(3, 3);
    },
  },
  {
    label: t('ed.popups.line', 'Line'),
    keywords: 'divider rule horizontal separator',
    run: addBefore('horizontalRule'),
  },
  {
    label: t('ed.popups.pageBreak', 'Page break'),
    keywords: 'new page',
    run: addBefore('pageBreak'),
  },
  {
    label: t('ed.popups.contents', 'Contents'),
    keywords: 'toc table of contents index',
    run: addBefore('toc'),
  },
  {
    label: t('ed.popups.header', 'Header'),
    keywords: 'top running page',
    run: (block, from, to) => {
      apply((t) => deleteText(t, { target: { block }, from, to }), { block, offset: from });
      enterRunningHere('header');
    },
  },
  {
    label: t('ed.popups.footer', 'Footer'),
    keywords: 'bottom running page number',
    run: (block, from, to) => {
      apply((t) => deleteText(t, { target: { block }, from, to }), { block, offset: from });
      enterRunningHere('footer');
    },
  },
];

export function matchCommands(query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return COMMANDS;
  return COMMANDS.filter((c) => c.label.toLowerCase().includes(q) || c.keywords.includes(q));
}

function SlashMenu({ popup }: { popup: Extract<Popup, { kind: 'slash' }> }) {
  const query = useQueryText(popup.block, popup.from, '/');
  const items = matchCommands(query ?? '');
  const caret = useEditor((state) => state.text?.focus.offset ?? popup.from);
  const { active, setActive } = useListKeys(items, (item) =>
    item.run(popup.block, popup.from, caret),
  );
  useEffect(() => {
    // The `/` was deleted or the caret left: the menu goes.
    if (query === null) useEditor.getState().setPopup(null);
  }, [query]);
  if (query === null || items.length === 0) return null;
  return (
    <Floating
      at={{ block: popup.block, offset: popup.from }}
      label={t('ed.popups.insert', 'Insert')}
    >
      <ul aria-label={t('ed.popups.commands', 'Commands')} className="max-h-72 overflow-auto">
        {items.map((item, i) => (
          <li key={item.label}>
            <button
              type="button"
              data-active={i === active}
              className={cn(
                'flex w-full items-center justify-between gap-4 rounded-sm px-2 py-1 text-left',
                i === active && 'bg-surface-muted',
              )}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => item.run(popup.block, popup.from, caret)}
            >
              {item.label}
              {item.hint && <span className="text-sm text-fg-muted">{item.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Floating>
  );
}

// ---- Fields ----

/** Paths a field can show: the data schema's, the sample data's (arrays left out) and those in use. */
export function fieldPaths(template: TemplateDocument): string[] {
  const paths = new Set<string>();
  const fromSchema = (node: DataSchemaNode | undefined, at: string, depth: number) => {
    if (!node || depth > 8) return;
    const types = Array.isArray(node.type) ? node.type : [node.type];
    if (node.properties) {
      for (const [key, child] of Object.entries(node.properties)) {
        fromSchema(child, at ? `${at}.${key}` : key, depth + 1);
      }
    } else if (at && !types.includes('array')) paths.add(at);
  };
  const fromData = (value: JsonValue | undefined, at: string, depth: number) => {
    if (depth > 8 || Array.isArray(value)) return;
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        fromData(child as JsonValue, at ? `${at}.${key}` : key, depth + 1);
      }
    } else if (at) paths.add(at);
  };
  fromSchema(template.dataSchema, '', 0);
  fromData(template.sampleData as JsonValue | undefined, '', 0);
  // Fields the text already shows, even before there is data for them.
  walkTemplate(template, (node) => {
    if (node.kind === 'Run' && node.value.r === 'field') paths.add(node.value.path);
  });
  return [...paths].sort();
}

function FieldPicker({ popup }: { popup: Extract<Popup, { kind: 'field' }> }) {
  const template = useEditor((state) => state.template);
  const typed = useQueryText(popup.block, popup.from, popup.replace ? '' : '{{');
  const [search, setSearch] = useState('');
  const query = popup.replace ? search : (typed ?? '');
  const caret = useEditor((state) => state.text?.focus.offset ?? popup.from);
  const all = template ? fieldPaths(template) : [];
  const q = query.replace(/}+$/, '').trim();
  const items = [...all.filter((path) => path.toLowerCase().includes(q.toLowerCase()))];
  // A path not in the data yet can still be typed in full.
  if (q && /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)*$/.test(q) && !items.includes(q)) items.push(q);
  const choose = (path: string) => {
    const { block, from } = popup;
    if (popup.replace) {
      apply(
        (t) => {
          const runs = runsOf(t, block) ?? [];
          const [, rest] = splitAt(runs, from);
          const existing = rest[0];
          const marks = existing && existing.r === 'field' ? existing.marks : undefined;
          return replaceInline(t, {
            target: { block },
            at: from,
            run: { r: 'field', path, ...(marks && { marks }) },
          });
        },
        { block, offset: from + 1 },
      );
      return;
    }
    apply(
      (t) =>
        insertField(deleteText(t, { target: { block }, from, to: caret }), {
          target: { block },
          at: from,
          path,
        }),
      { block, offset: from + 1 },
    );
  };
  const { active, setActive } = useListKeys(items, choose);
  useEffect(() => {
    if (!popup.replace && typed === null) useEditor.getState().setPopup(null);
  }, [typed, popup.replace]);
  if (!popup.replace && typed === null) return null;
  return (
    <Floating
      at={{ block: popup.block, offset: popup.from }}
      label={t('ed.popups.insertADataField', 'Insert a data field')}
    >
      {popup.replace && (
        <Input
          autoFocus
          aria-label={t('ed.popups.fieldPath', 'Field path')}
          placeholder={t('ed.popups.searchFields', 'Search fields')}
          className="mb-1"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (popupKey(event.nativeEvent)) event.preventDefault();
          }}
        />
      )}
      <ul aria-label={t('ed.popups.fields', 'Fields')} className="max-h-60 overflow-auto">
        {items.map((path, i) => (
          <li key={path}>
            <button
              type="button"
              className={cn(
                'w-full rounded-sm px-2 py-1 text-left font-mono text-sm',
                i === active && 'bg-surface-muted',
              )}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(path)}
            >
              {path}
            </button>
          </li>
        ))}
        {items.length === 0 && (
          <li className="px-2 py-1 text-sm text-fg-muted">
            {t('ed.popups.typeAFieldName', 'Type a field name, such as customer.name')}
          </li>
        )}
      </ul>
    </Floating>
  );
}

function splitAt(runs: readonly Run[], offset: number): [Run[], Run[]] {
  let start = 0;
  for (const [i, run] of runs.entries()) {
    if (start === offset) return [runs.slice(0, i), runs.slice(i)];
    start += run.r === 'text' ? run.text.length : 1;
  }
  return [[...runs], []];
}

// ---- Links ----

/** Links a person may set: web and mail addresses, and `#blockId` inside the document. */
export function normalizeLink(value: string): string | null {
  const url = value.trim();
  if (!url) return null;
  if (/^#[\w-]+$/.test(url)) return url;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(url)) return url;
  if (/^[^\s@/]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`;
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Ctrl+K: the link at the caret, else the selection in its first block. */
export function openLinkEditor() {
  const { template, text, setPopup } = useEditor.getState();
  if (!template || !text) return;
  const [from, to] = ordered(text);
  const runs = runsOf(template, from.block) ?? [];
  const around = linkAt(runs, from.offset);
  if (collapsed(text) && around) {
    setPopup({
      kind: 'link',
      block: from.block,
      from: around.from,
      to: around.to,
      url: around.link,
    });
    return;
  }
  const end = to.block === from.block ? to.offset : modelText(runs).length;
  const own = around && around.from <= from.offset && around.to >= end ? around.link : '';
  setPopup({ kind: 'link', block: from.block, from: from.offset, to: end, url: own });
}

export function removeLink(block: string, from: number, to: number) {
  apply(
    (t) =>
      setRunMarks(t, {
        target: { block },
        from,
        to,
        marks: { link: null, color: null, underline: null },
      }),
    { block, offset: to },
  );
}

function LinkEditor({ popup }: { popup: Extract<Popup, { kind: 'link' }> }) {
  const [text, setText] = useState('');
  const [url, setUrl] = useState(popup.url);
  const [problem, setProblem] = useState<string | null>(null);
  const empty = popup.from === popup.to;
  const save = () => {
    const link = normalizeLink(url);
    if (!link) {
      setProblem(
        t(
          'ed.popups.enterAWebAddress',
          'Enter a web address, an email address, or # and a block ID.',
        ),
      );
      return;
    }
    const { block, from, to } = popup;
    if (empty) {
      const shown = text.trim() || url.trim();
      apply(
        (t) =>
          insertText(t, {
            target: { block },
            at: from,
            text: shown,
            marks: { link, ...LINK_LOOK },
          }),
        { block, offset: from + shown.length },
      );
    } else {
      apply((t) => setRunMarks(t, { target: { block }, from, to, marks: { link, ...LINK_LOOK } }), {
        block,
        offset: to,
      });
    }
  };
  const cancel = () => {
    useEditor.getState().setPopup(null);
    backToText();
  };
  return (
    <Floating at={{ block: popup.block, offset: popup.from }} label={t('ed.popups.link', 'Link')}>
      <form
        className="flex w-72 flex-col gap-2 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
          }
        }}
      >
        {empty && (
          <Input
            aria-label={t('ed.popups.text', 'Text')}
            placeholder={t('ed.popups.text', 'Text')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <Input
          autoFocus
          aria-label={t('ed.popups.link', 'Link')}
          placeholder={t('ed.popups.pasteOrTypeA', 'Paste or type a link')}
          value={url}
          aria-invalid={problem ? true : undefined}
          onChange={(e) => {
            setUrl(e.target.value);
            setProblem(null);
          }}
        />
        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={cancel}>
            {t('ed.popups.cancel', 'Cancel')}
          </Button>
          <Button type="submit" size="sm">
            {t('ed.popups.apply', 'Apply')}
          </Button>
        </div>
      </form>
    </Floating>
  );
}

// ---- Ruby (adr/0226) ----

/** The ruby run at a model offset (each counts as one character), with its offset. */
function rubyAt(runs: readonly Run[], offset: number) {
  let at = 0;
  for (const run of runs) {
    const length = run.r === 'text' ? run.text.length : 1;
    if (run.r === 'ruby' && offset >= at && offset <= at + 1) return { from: at, text: run.text };
    at += length;
  }
  return undefined;
}

/** The ruby at the caret, else ruby for the selected text in its first block. */
export function openRubyEditor() {
  const { template, text, setPopup } = useEditor.getState();
  if (!template || !text) return;
  const [from, to] = ordered(text);
  const runs = runsOf(template, from.block) ?? [];
  const end = to.block === from.block ? to.offset : from.offset;
  const around = rubyAt(runs, from.offset);
  if (around && (collapsed(text) || end - from.offset <= 1)) {
    const { from: start, text: own } = around;
    setPopup({ kind: 'ruby', block: from.block, from: start, to: start + 1, text: own });
    return;
  }
  if (end === from.offset) {
    announce(t('ed.popups.selectTextForRuby', 'Select the text to put ruby over.'));
    return;
  }
  setPopup({ kind: 'ruby', block: from.block, from: from.offset, to: end, text: '' });
}

function RubyEditor({ popup }: { popup: Extract<Popup, { kind: 'ruby' }> }) {
  const [value, setValue] = useState(popup.text);
  const { block, from, to } = popup;
  const save = (text: string | null) => {
    if (text !== null && text.trim() === '') return;
    apply((t) => setRuby(t, { target: { block }, from, to, text: text?.trim() ?? null }), {
      block,
      offset: text === null ? from : from + 1,
    });
  };
  const cancel = () => {
    useEditor.getState().setPopup(null);
    backToText();
  };
  return (
    <Floating at={{ block, offset: from }} label={t('ed.popups.ruby', 'Ruby')}>
      <form
        className="flex w-72 flex-col gap-2 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
          }
        }}
      >
        <Input
          autoFocus
          aria-label={t('ed.popups.rubyText', 'Text above')}
          placeholder={t('ed.popups.rubyHint', 'Reading or note set small above the text')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          {popup.text && (
            <Button type="button" variant="ghost" size="sm" onClick={() => save(null)}>
              {t('ed.popups.removeRuby', 'Remove ruby')}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={cancel}>
            {t('ed.popups.cancel', 'Cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={value.trim() === ''}>
            {t('ed.popups.apply', 'Apply')}
          </Button>
        </div>
      </form>
    </Floating>
  );
}

/** The card shown while the caret is in a link: open it, edit it or remove it. */
function LinkCard() {
  const template = useEditor((state) => state.template);
  const text = useEditor((state) => state.text);
  const popup = useEditor((state) => state.popup);
  if (!template || !text || !collapsed(text) || popup) return null;
  const around = linkAt(runsOf(template, text.focus.block) ?? [], text.focus.offset);
  if (!around) return null;
  const { from, to, link } = around;
  const block = text.focus.block;
  const external = !link.startsWith('#');
  return (
    <Floating at={{ block, offset: from }} label={t('ed.popups.link', 'Link')}>
      <div className="flex items-center gap-1 px-1">
        {external ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex max-w-60 items-center gap-1 truncate text-sm text-primary underline"
          >
            <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{link}</span>
          </a>
        ) : (
          <span className="text-sm">{link}</span>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.popups.editLink', 'Edit link')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() =>
            useEditor.getState().setPopup({ kind: 'link', block, from, to, url: link })
          }
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.popups.removeLink', 'Remove link')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => removeLink(block, from, to)}
        >
          <Unlink />
        </Button>
      </div>
    </Floating>
  );
}

// ---- Formulas ----

// The structural formula editor loads when first opened: it is not needed to open the studio.
const FormulaEditor = lazy(() =>
  import('./formula-editor').then((module) => ({ default: module.FormulaEditor })),
);

function FormulaPopup({ popup }: { popup: Extract<Popup, { kind: 'formula' }> }) {
  const template = useEditor.getState().template;
  const old = template ? splitAt(runsOf(template, popup.block) ?? [], popup.at)[1][0] : undefined;
  const mode = old?.r === 'formula' && popup.replace ? old.mode : 'math';
  const save = ({ mode, latex }: FormulaValue) => {
    const { block, at } = popup;
    const run = { r: 'formula' as const, mode, latex };
    apply(
      (t) =>
        popup.replace
          ? replaceInline(t, { target: { block }, at, run })
          : insertInline(t, { target: { block }, at, run }),
      { block, offset: at + 1 },
    );
  };
  const cancel = () => {
    useEditor.getState().setPopup(null);
    backToText();
  };
  return (
    <Floating
      at={{ block: popup.block, offset: popup.at }}
      label={t('ed.popups.formula', 'Formula')}
      width={480}
    >
      <Suspense
        fallback={
          <p className="p-2 text-sm text-fg-muted">
            {t('ed.popups.openingTheFormulaEditor', 'Opening the formula editor…')}
          </p>
        }
      >
        <FormulaEditor value={{ mode, latex: popup.latex }} onSave={save} onCancel={cancel} />
      </Suspense>
    </Floating>
  );
}

/** Double click on a formula or a field opens its editor. True if there was one at the point. */
export function openObjectAt(x: number): boolean {
  const { template, text, setPopup } = useEditor.getState();
  if (!template || !text) return false;
  const { block, offset } = text.focus;
  const runs = runsOf(template, block) ?? [];
  const box = caretBox(textIndex(), block, displayOf(template, text.focus));
  // The object after the caret if the point is right of it, else the one before.
  const at = box && x >= box.x ? offset : offset - 1;
  const run = splitAt(runs, at)[1][0];
  if (!run || at < 0) return false;
  if (run.r === 'formula') {
    setPopup({ kind: 'formula', block, at, latex: run.latex, replace: true });
    return true;
  }
  if (run.r === 'field') {
    setPopup({ kind: 'field', block, from: at, replace: true });
    return true;
  }
  return false;
}

export function Popups() {
  const popup = useEditor((state) => state.popup);
  // Tests and the accessibility mirror read which editor is open.
  useEffect(() => {
    document.documentElement.dataset.editorPopup = popup?.kind ?? '';
  }, [popup]);
  const key = popup ? JSON.stringify([popup.kind, popup.block]) : 'none';
  if (!popup) return <LinkCard />;
  if (popup.kind === 'slash') return <SlashMenu key={key} popup={popup} />;
  if (popup.kind === 'field') return <FieldPicker key={key} popup={popup} />;
  if (popup.kind === 'link') return <LinkEditor key={key} popup={popup} />;
  if (popup.kind === 'ruby') return <RubyEditor key={key} popup={popup} />;
  return <FormulaPopup key={key} popup={popup} />;
}
