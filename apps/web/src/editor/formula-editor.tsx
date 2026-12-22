// The structural formula editor (4.9, M4; docs/specs/math-chem-design.md, section 7; adr/0159). The
// engine worker draws the formula with caret marks; this component keeps the tree and cursor, maps keys
// to core's pure commands (each one undo step), and draws the caret, selection and empty slots over the
// drawing. A live region speaks the current slot and a hidden MathML mirror reads the whole formula.
import {
  chemTokens,
  type MathEdit,
  type MathRow,
  type MatrixKind,
  mathEdit as m,
  parseLatex,
  serializeLatex,
  speakMath,
  updateBlock,
  walkTemplate,
} from '@pageloom/core';
import { mathToMathml } from '@pageloom/engine';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
} from '@pageloom/ui';
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import {
  caretMark,
  chemStep,
  ELEMENTS,
  elementCell,
  elementNear,
  type FormulaMark,
  hitFormula,
  keyPath,
  pathKey,
  rowBox,
} from './formula-model';
import { CHEM_PALETTE, MATH_PALETTE, MATRIX_STYLES, type PaletteAction } from './formula-palette';
import { CSS_PX_PER_PT } from './geometry';
import { useEditor } from './store';
import { blockById } from './template-index';

/** Points the formula is drawn at in the editor. */
const SIZE = 18;

export interface FormulaValue {
  mode: 'math' | 'chem';
  latex: string;
}

interface History {
  past: MathEdit[];
  present: MathEdit;
  future: MathEdit[];
}

const MOST_UNDO = 200;

/** The tree of stored LaTeX, or undefined when it does not read (the editor then starts empty). */
function treeOf(latex: string): MathRow | undefined {
  const parsed = parseLatex(latex);
  return parsed.ok ? parsed.tree : undefined;
}

/** The `<math>` element in pasted text (Word may write it as `<mml:math>`), or undefined. */
function mathmlIn(text: string): string | undefined {
  const plain = text
    .replaceAll('<mml:', '<')
    .replaceAll('</mml:', '</')
    .replaceAll('<m:', '<')
    .replaceAll('</m:', '</');
  const start = plain.indexOf('<math');
  const end = plain.lastIndexOf('</math>');
  return start >= 0 && end > start ? plain.slice(start, end + 7) : undefined;
}

/** MathML read by the HTML importer (loaded on first use), as LaTeX; undefined when it can't be read. */
async function latexOfMathml(text: string): Promise<string | undefined> {
  const math = mathmlIn(text);
  if (!math) return undefined;
  const { htmlToTemplate } = await import('./html-paste');
  const { template, unsupported } = htmlToTemplate(
    `<!DOCTYPE html><html><body><p>${math}</p></body></html>`,
  );
  if (unsupported.some((item) => item.startsWith('MathML'))) return undefined;
  let latex: string | undefined;
  walkTemplate(template, (node) => {
    if (latex !== undefined) return;
    if (node.kind === 'Block' && node.value.t === 'formula')
      latex = (node.value as { latex: string }).latex;
    if (node.kind === 'Block' && 'runs' in node.value) {
      const run = (node.value as { runs: { r: string; latex?: string }[] }).runs.find(
        (r) => r.r === 'formula',
      );
      if (run?.latex !== undefined) latex = run.latex;
    }
  });
  return latex;
}

/** The size picker remembers its last choice while the studio is open. */
const lastMatrix = { rows: 2, cols: 2, kind: 'pmatrix' as MatrixKind };

interface Drawing {
  bitmap: ImageBitmap;
  /** How long the worker took, for the e2e report. */
  ms: number;
  width: number;
  height: number;
  marks: FormulaMark[];
}

export function FormulaEditor({
  value,
  onSave,
  onCancel,
}: {
  value: FormulaValue;
  onSave(value: FormulaValue): void;
  onCancel(): void;
}) {
  const [mode, setMode] = useState(value.mode);
  const [chem, setChem] = useState(value.mode === 'chem' ? value.latex : '');
  const [history, setHistory] = useState<History>(() => {
    const tree = value.mode === 'math' ? treeOf(value.latex) : undefined;
    return { past: [], present: m.startEdit(tree), future: [] };
  });
  const edit = history.present;
  const [command, setCommand] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [picker, setPicker] = useState(false);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const statusId = useId();

  // ---- Drawing: the engine lays the tree out with caret marks; a newer request wins.
  const requested = useRef(0);
  useEffect(() => {
    if (mode !== 'math') return;
    const ask = ++requested.current;
    const scale = Math.max(1, window.devicePixelRatio || 1) * CSS_PX_PER_PT;
    getEngine()
      .formula(edit.tree, SIZE, true, scale)
      .then((drawn) => {
        if (ask !== requested.current) {
          drawn.bitmap.close();
          return;
        }
        setDrawing((old) => {
          old?.bitmap.close();
          return drawn;
        });
      })
      .catch(() => {});
  }, [edit.tree, mode]);
  // Keystroke to screen (budget: one frame, docs/design/editor.md), reported as a performance mark.
  const keyAt = useRef<number | null>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target || !drawing) return;
    target.width = drawing.bitmap.width;
    target.height = drawing.bitmap.height;
    target.getContext('2d')?.drawImage(drawing.bitmap, 0, 0);
    if (keyAt.current !== null) {
      const ms = performance.now() - keyAt.current;
      keyAt.current = null;
      performance.mark('pageloom:formula.keystroke', { detail: { ms } });
    }
  }, [drawing]);

  const focusSheet = () => sheet.current?.focus({ preventScroll: true });
  useEffect(() => {
    if (mode === 'math') sheet.current?.focus({ preventScroll: true });
  }, [mode]);

  // ---- Editing.
  const apply = (change: (e: MathEdit) => MathEdit) => {
    setNotice('');
    setHistory((h) => {
      const next = change(h.present);
      if (next === h.present) return h;
      if (next.tree === h.present.tree) return { ...h, present: next };
      return { past: [...h.past.slice(-MOST_UNDO + 1), h.present], present: next, future: [] };
    });
  };
  const undo = () =>
    setHistory((h) => {
      const before = h.past.at(-1);
      return before
        ? { past: h.past.slice(0, -1), present: before, future: [h.present, ...h.future] }
        : h;
    });
  const redo = () =>
    setHistory((h) => {
      const [after, ...rest] = h.future;
      return after ? { past: [...h.past, h.present], present: after, future: rest } : h;
    });

  const save = () => {
    if (mode === 'chem') {
      const text = chem.trim();
      if (text) onSave({ mode: 'chem', latex: text });
      else onCancel();
      return;
    }
    const latex = serializeLatex(edit.tree);
    if (latex) onSave({ mode: 'math', latex });
    else onCancel();
  };

  const runAction = (action: PaletteAction) => {
    if ('picker' in action) setPicker(true);
    else if ('template' in action) {
      const template = action.template;
      apply((e) => (m.selection(e) ? m.wrapSelection(e, template) : m.insertTemplate(e, template)));
    } else {
      const symbol = action.symbol;
      apply((e) => m.insertSymbol(e, symbol));
    }
    focusSheet();
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    keyAt.current = performance.now();
    const key = event.key;
    const mod = event.ctrlKey || event.metaKey;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (command !== null && !mod) {
      if (key.length === 1 && ((key >= 'a' && key <= 'z') || (key >= 'A' && key <= 'Z'))) {
        setCommand(command + key);
        return done();
      }
      if (key === 'Backspace') {
        setCommand(command ? command.slice(0, -1) : null);
        return done();
      }
      if (key === 'Escape') {
        setCommand(null);
        return done();
      }
      const name = command;
      setCommand(null);
      if (name) apply((e) => m.insertCommand(e, name));
      if (key === ' ' || key === 'Enter' || key === 'Tab') return done();
    }
    if (mod) {
      const lower = key.toLowerCase();
      if (lower === 'z' && !event.shiftKey) return (done(), undo());
      if (lower === 'y' || (lower === 'z' && event.shiftKey)) return (done(), redo());
      if (key === 'Enter') return (done(), save());
      return;
    }
    if (event.shiftKey && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) {
      const to = { ArrowLeft: 'left', ArrowRight: 'right', Home: 'start', End: 'end' } as const;
      apply((e) => m.extendSelection(e, to[key as keyof typeof to]));
      return done();
    }
    switch (key) {
      case 'ArrowLeft':
        return (done(), apply(m.moveLeft));
      case 'ArrowRight':
        return (done(), apply(m.moveRight));
      case 'ArrowUp':
        return (done(), apply(m.moveUp));
      case 'ArrowDown':
        return (done(), apply(m.moveDown));
      case 'Home':
        return (done(), apply(m.moveHome));
      case 'End':
        return (done(), apply(m.moveEnd));
      case 'Tab':
        return (done(), apply(event.shiftKey ? m.tabPrev : m.tabNext));
      case 'Backspace':
        return (done(), apply(m.backspace));
      case 'Delete':
        return (done(), apply(m.deleteForward));
      case 'Escape':
        done();
        if (edit.cursor.path.length === 0 && !m.selection(edit)) onCancel();
        else apply(m.exitSlot);
        return;
      case 'Enter':
        done();
        if (m.matrixAt(edit)) apply(m.newGridRow);
        else save();
        return;
    }
    if (key.length !== 1 && [...key].length !== 1) return;
    done();
    if (key === ' ') return;
    if (key === '\\') return setCommand('');
    if (key === '&' && m.matrixAt(edit)) return apply(m.newGridColumn);
    const templates: Record<string, Parameters<typeof m.insertTemplate>[1]> = {
      '/': 'frac',
      '^': 'sup',
      _: 'sub',
      '(': 'paren',
      '[': 'bracket',
    };
    const template = templates[key];
    if (template) return apply((e) => m.insertTemplate(e, template));
    if (key === '|' && m.selection(edit)) return apply((e) => m.wrapSelection(e, 'abs'));
    if (key === ')' || key === ']') return apply((e) => m.closeBracket(e, key));
    apply((e) => m.insertChar(e, key));
  };

  const onCopy = (event: ClipboardEvent<HTMLDivElement>, cut = false) => {
    const tree = m.selectedTree(edit) ?? edit.tree;
    event.preventDefault();
    event.clipboardData.setData('text/plain', serializeLatex(tree));
    event.clipboardData.setData('application/mathml+xml', mathToMathml(tree));
    if (cut && m.selection(edit)) apply(m.deleteSelection);
  };
  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain').trim();
    // MathML, from another editor or from Word ("Copy MathML to the clipboard as plain text").
    const mathml =
      event.clipboardData.getData('application/mathml+xml') ||
      [event.clipboardData.getData('text/html'), text].find((t) => mathmlIn(t) !== undefined) ||
      '';
    if (mathmlIn(mathml) !== undefined) {
      void latexOfMathml(mathml).then((latex) => {
        const pasted = latex === undefined ? undefined : m.insertLatex(edit, latex);
        if (!pasted || pasted.error)
          setNotice(t('ed.formulaEditor.couldNotReadThat', 'Could not read that MathML formula.'));
        else apply(() => pasted.edit);
      });
      return;
    }
    if (!text) return;
    // Text copied from a document often keeps its $…$ or $$…$$.
    let from = 0;
    let to = text.length;
    while (text[from] === '$' && from < to) from++;
    while (text[to - 1] === '$' && to > from) to--;
    const { edit: next, error } = m.insertLatex(edit, text.slice(from, to));
    if (error)
      setNotice(t('ed.formulaEditor.couldNotPaste', 'Could not paste: {error}', { error }));
    else apply(() => next);
  };

  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!drawing || event.button !== 0) return;
    event.preventDefault();
    focusSheet();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / CSS_PX_PER_PT;
    const y = (event.clientY - rect.top) / CSS_PX_PER_PT;
    const hit = hitFormula(drawing.marks, x, y);
    setCommand(null);
    apply((e) => {
      const at = { ...e, cursor: hit };
      if (!event.shiftKey || pathKey(hit.path) !== pathKey(e.cursor.path)) return at;
      return m.selectRange(e, e.cursor.anchor ?? e.cursor.index, hit.index);
    });
  };

  // ---- What the overlay and the screen reader get.
  const status =
    command !== null
      ? t('ed.formulaEditor.typingACommand', 'Typing a command: {command}', {
          command: `\\${command}`,
        })
      : notice || m.describeCursor(edit);
  const spoken = useMemo(() => {
    const row = m.rowAt(edit.tree, edit.cursor.path);
    return row && row.items.length > 0 ? speakMath(row) : 'empty';
  }, [edit]);
  const mathml = useMemo(() => mathToMathml(edit.tree, true), [edit.tree]);
  const grid = m.matrixAt(edit);

  return (
    <div className="flex w-[30rem] max-w-[90vw] flex-col gap-2 p-2" data-formula-editor>
      <div
        className="flex items-center gap-1"
        role="radiogroup"
        aria-label={t('ed.formulaEditor.formulaKind', 'Formula kind')}
      >
        {(['math', 'chem'] as const).map((kind) => (
          <Button
            key={kind}
            size="sm"
            role="radio"
            aria-checked={mode === kind}
            variant={mode === kind ? 'secondary' : 'ghost'}
            onClick={() => setMode(kind)}
          >
            {kind === 'math'
              ? t('ed.formulaEditor.math', 'Math')
              : t('ed.formulaEditor.chemistry', 'Chemistry')}
          </Button>
        ))}
      </div>
      {mode === 'chem' ? (
        <ChemEditor value={chem} onChange={setChem} onSave={save} onCancel={onCancel} />
      ) : (
        <>
          <Palette onAction={runAction} />
          {picker && (
            <MatrixPicker
              onInsert={(rows, cols, kind) => {
                setPicker(false);
                Object.assign(lastMatrix, { rows, cols, kind });
                apply((e) => m.insertMatrix(e, rows, cols, kind));
                focusSheet();
              }}
              onClose={() => {
                setPicker(false);
                focusSheet();
              }}
            />
          )}
          {grid && <MatrixTools edit={edit} apply={apply} />}
          {/* biome-ignore lint/a11y/useSemanticElements: a drawn formula, typed into like a text box. */}
          <div
            ref={sheet}
            role="textbox"
            tabIndex={0}
            aria-label={t('ed.formulaEditor.formula', 'Formula')}
            aria-roledescription="formula editor"
            aria-describedby={statusId}
            data-formula-sheet
            className="relative min-h-20 cursor-text overflow-auto rounded-md border bg-white outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onKeyDown={onKey}
            onCopy={(event) => onCopy(event)}
            onCut={(event) => onCopy(event, true)}
            onPaste={onPaste}
          >
            {drawing && (
              <div
                className="relative mx-auto"
                style={{
                  width: drawing.width * CSS_PX_PER_PT,
                  height: drawing.height * CSS_PX_PER_PT,
                }}
                onPointerDown={onPointer}
              >
                <canvas
                  ref={canvas}
                  aria-hidden
                  className="absolute inset-0 h-full w-full"
                  data-formula-canvas
                  data-ms={drawing.ms.toFixed(1)}
                />
                <Overlay drawing={drawing} edit={edit} tree={edit.tree} />
              </div>
            )}
          </div>
          <p id={statusId} className="text-sm text-fg-muted" data-formula-status>
            {status}
          </p>
          <p className="sr-only" aria-live="polite">
            {spoken}
          </p>
          <div
            className="sr-only"
            data-formula-mathml
            // biome-ignore lint/security/noDangerouslySetInnerHtml: MathML for screen readers from our own writer, all text escaped.
            dangerouslySetInnerHTML={{ __html: mathml }}
          />
        </>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-fg-muted">
          {t('ed.formulaEditor.enterToInsertEsc', 'Enter to insert, Esc to cancel')}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('ed.formulaEditor.cancel', 'Cancel')}
          </Button>
          <Button size="sm" onClick={save}>
            {t('ed.formulaEditor.insert', 'Insert')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Caret, selection, active slot and dashed boxes for empty slots, over the engine's drawing. */
function Overlay({ drawing, edit, tree }: { drawing: Drawing; edit: MathEdit; tree: MathRow }) {
  const px = (pt: number) => pt * CSS_PX_PER_PT;
  const activeKey = pathKey(edit.cursor.path);
  const caret = caretMark(drawing.marks, edit.cursor);
  const range = m.selection(edit);
  const boxes = drawing.marks.filter((mark) => mark.index === -1);
  const empty = boxes.filter((mark) => m.rowAt(tree, keyPath(mark.row))?.items.length === 0);
  const active = activeKey === '' ? undefined : rowBox(drawing.marks, activeKey);
  let selection: { left: number; right: number; top: number; bottom: number } | undefined;
  if (range) {
    const from = caretMark(drawing.marks, { path: edit.cursor.path, index: range[0] });
    const to = caretMark(drawing.marks, { path: edit.cursor.path, index: range[1] });
    if (from && to) {
      selection = { left: from.x, right: to.x, top: from.top, bottom: from.bottom };
    }
  }
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {active && (
        <div
          className="absolute rounded-sm bg-primary/10"
          style={{
            left: px(active.x),
            top: px(active.top),
            width: px(active.width ?? 0),
            height: px(active.bottom - active.top),
          }}
        />
      )}
      {empty.map((mark) => (
        <div
          key={mark.row}
          data-placeholder={mark.row}
          className={cn(
            'absolute rounded-sm border border-dashed',
            mark.row === activeKey ? 'border-primary bg-primary/15' : 'border-fg-muted/60',
          )}
          style={{
            left: px(mark.x),
            top: px(mark.top),
            width: px(mark.width ?? 0),
            height: px(mark.bottom - mark.top),
          }}
        />
      ))}
      {selection && (
        <div
          className="absolute bg-primary/25"
          data-formula-selection
          style={{
            left: px(selection.left),
            top: px(selection.top),
            width: px(selection.right - selection.left),
            height: px(selection.bottom - selection.top),
          }}
        />
      )}
      {caret && !range && (
        <div
          data-formula-caret
          className="absolute w-px animate-pulse bg-fg"
          style={{ left: px(caret.x), top: px(caret.top), height: px(caret.bottom - caret.top) }}
        />
      )}
    </div>
  );
}

function Palette({ onAction }: { onAction(action: PaletteAction): void }) {
  const [tab, setTab] = useState(0);
  const keys = MATH_PALETTE[tab]?.keys ?? [];
  return (
    <div className="grid gap-1" data-formula-palette>
      <div
        role="tablist"
        aria-label={t('ed.formulaEditor.palette', 'Palette')}
        className="flex flex-wrap gap-1"
      >
        {MATH_PALETTE.map((t, i) => (
          <button
            key={t.name}
            type="button"
            role="tab"
            aria-selected={i === tab}
            className={cn(
              'rounded px-2 py-0.5 text-xs',
              i === tab ? 'bg-secondary font-medium' : 'text-fg-muted hover:bg-muted',
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setTab(i)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={MATH_PALETTE[tab]?.name} className="flex flex-wrap gap-1">
        {keys.map((key) => (
          <button
            key={key.title}
            type="button"
            title={key.title}
            // The name starts with what the key shows, so speech and sight agree.
            aria-label={`${key.label}, ${key.title}`}
            className="h-8 min-w-8 rounded border bg-surface px-1.5 text-sm hover:bg-muted"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onAction(key.action)}
          >
            {key.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The matrix size picker (section 7.4): a 6 × 6 grid, size fields up to 10 × 10, and the style. */
function MatrixPicker({
  onInsert,
  onClose,
}: {
  onInsert(rows: number, cols: number, kind: MatrixKind): void;
  onClose(): void;
}) {
  const [size, setSize] = useState({ rows: lastMatrix.rows, cols: lastMatrix.cols });
  const [kind, setKind] = useState<MatrixKind>(lastMatrix.kind);
  const rowsId = useId();
  const colsId = useId();
  const styleId = useId();
  const clamp = (n: number) => Math.max(1, Math.min(10, Math.floor(n) || 1));
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <fieldset
      aria-label={t('ed.formulaEditor.matrixSize', 'Matrix size')}
      className="grid gap-2 rounded-md border bg-surface p-2"
      data-matrix-picker
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="grid w-fit grid-cols-6 gap-0.5">
        {Array.from({ length: 36 }, (_, i) => {
          const r = Math.floor(i / 6) + 1;
          const c = (i % 6) + 1;
          const lit = r <= size.rows && c <= size.cols;
          return (
            <button
              key={`${r}x${c}`}
              ref={i === 0 ? first : undefined}
              type="button"
              aria-label={`${plural(r, 'row')} × ${plural(c, 'column')}`}
              className={cn('size-5 rounded-sm border', lit ? 'bg-primary/40' : 'bg-surface')}
              onPointerEnter={() => setSize({ rows: r, cols: c })}
              onFocus={() => setSize({ rows: r, cols: c })}
              onClick={() => onInsert(r, c, kind)}
            />
          );
        })}
      </div>
      <p className="text-xs text-fg-muted" aria-live="polite">
        {plural(size.rows, 'row')} × {plural(size.cols, 'column')}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <Label htmlFor={rowsId}>{t('ed.formulaEditor.rows', 'Rows')}</Label>
          <Input
            id={rowsId}
            type="number"
            min={1}
            max={10}
            className="w-16"
            value={size.rows}
            onChange={(event) =>
              setSize((s) => ({ ...s, rows: clamp(Number(event.target.value)) }))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') onInsert(size.rows, size.cols, kind);
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={colsId}>{t('ed.formulaEditor.columns', 'Columns')}</Label>
          <Input
            id={colsId}
            type="number"
            min={1}
            max={10}
            className="w-16"
            value={size.cols}
            onChange={(event) =>
              setSize((s) => ({ ...s, cols: clamp(Number(event.target.value)) }))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') onInsert(size.rows, size.cols, kind);
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={styleId}>{t('ed.formulaEditor.brackets', 'Brackets')}</Label>
          <NativeSelect
            id={styleId}
            value={kind}
            onChange={(event) => setKind(event.target.value as MatrixKind)}
          >
            {MATRIX_STYLES.map((style) => (
              <option key={style.kind} value={style.kind}>
                {style.label} {style.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button size="sm" onClick={() => onInsert(size.rows, size.cols, kind)}>
          {t('ed.formulaEditor.insertMatrix', 'Insert matrix')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('ed.formulaEditor.close', 'Close')}
        </Button>
      </div>
    </fieldset>
  );
}

/** The matrix toolbar (section 7.4), shown while the caret is anywhere inside a matrix. */
function MatrixTools({
  edit,
  apply,
}: {
  edit: MathEdit;
  apply(change: (e: MathEdit) => MathEdit): void;
}) {
  const grid = m.matrixAt(edit);
  if (!grid) return null;
  const { node, row, col } = grid;
  const title =
    node.kind === 'cases'
      ? t('ed.formulaEditor.casesRows', 'Cases, {rows} rows', { rows: node.rows })
      : node.kind === 'aligned'
        ? t('ed.formulaEditor.alignedEquationsLines', 'Aligned equations, {rows} lines', {
            rows: node.rows,
          })
        : t('ed.formulaEditor.matrix', 'Matrix {rows} × {cols}', {
            rows: node.rows,
            cols: node.cols,
          });
  const keep = (event: { preventDefault(): void }) => event.preventDefault();
  const tool = (label: string, change: (e: MathEdit) => MathEdit) => (
    <Button key={label} size="sm" variant="ghost" onMouseDown={keep} onClick={() => apply(change)}>
      {label}
    </Button>
  );
  return (
    <div
      role="toolbar"
      aria-label={t('ed.formulaEditor.matrixTools', 'Matrix tools')}
      className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 p-1 text-sm"
      data-matrix-tools
    >
      <span className="px-1 font-medium">{title}</span>
      <span className="px-1 text-fg-muted">
        row {row + 1}, column {col + 1}
      </span>
      {tool(t('ed.formulaEditor.rowAbove', 'Row above'), (e) => m.addRow(e, row))}
      {tool(t('ed.formulaEditor.rowBelow', 'Row below'), (e) => m.addRow(e, row + 1))}
      {tool(t('ed.formulaEditor.columnLeft', 'Column left'), (e) => m.addColumn(e, col))}
      {tool(t('ed.formulaEditor.columnRight', 'Column right'), (e) => m.addColumn(e, col + 1))}
      {tool(t('ed.formulaEditor.deleteRow', 'Delete row'), (e) => m.deleteRow(e, row))}
      {tool(t('ed.formulaEditor.deleteColumn', 'Delete column'), (e) => m.deleteColumn(e, col))}
      {node.kind !== 'aligned' &&
        MATRIX_STYLES.map((style) => (
          <Button
            key={style.kind}
            size="sm"
            variant={node.kind === style.kind ? 'secondary' : 'ghost'}
            aria-label={style.name}
            aria-pressed={node.kind === style.kind}
            onMouseDown={keep}
            onClick={() => apply((e) => m.setMatrixKind(e, style.kind))}
          >
            {style.label}
          </Button>
        ))}
      {tool(t('ed.formulaEditor.deleteMatrix', 'Delete matrix'), m.deleteMatrix)}
    </div>
  );
}

/** The editor for a formula block, in a dialog: from the properties panel or a double click (4.9). */
export function FormulaBlockDialog() {
  const id = useEditor((state) => state.formulaBlock);
  const template = useEditor((state) => state.template);
  const close = () => useEditor.getState().editFormula(null);
  const block = id && template ? blockById(template, id) : undefined;
  const formula =
    block?.t === 'formula'
      ? (block as unknown as { latex: string; mode?: 'math' | 'chem' })
      : undefined;
  return (
    <Dialog open={formula !== undefined} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-fit" onEscapeKeyDown={(event) => event.preventDefault()}>
        <DialogTitle>{t('ed.formulaEditor.editFormula', 'Edit formula')}</DialogTitle>
        <DialogDescription className="sr-only">
          Type the formula; the palette and the keyboard insert structures.
        </DialogDescription>
        {formula && id && (
          <FormulaEditor
            value={{ mode: formula.mode ?? 'math', latex: formula.latex }}
            onCancel={close}
            onSave={(value) => {
              useEditor.getState().run((t) => updateBlock(t, { id, set: { ...value } }));
              close();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Chemistry mode (4.9d; spec 7.2): the mhchem source in a line, the caret stepping over formatted tokens
 * (an arrow with its conditions is one step), the formula drawn by the engine below, and the chemistry
 * palette with the periodic table.
 */
function ChemEditor({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  onChange(value: string): void;
  onSave(): void;
  onCancel(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const statusId = useId();
  const caret = useRef<number | null>(null);
  const history = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const [drawing, setDrawing] = useState<{ url: string; width: number; height: number } | null>(
    null,
  );
  const parsed = useMemo(() => chemTokens(value), [value]);
  const spoken = useMemo(
    () => (parsed.ok && value.trim() ? speakMath({ items: [{ t: 'ce', text: value }] }) : ''),
    [parsed, value],
  );

  const change = (next: string, at: number) => {
    if (next === value) return;
    history.current = { past: [...history.current.past.slice(-MOST_UNDO + 1), value], future: [] };
    caret.current = at;
    onChange(next);
  };
  useEffect(() => {
    const at = caret.current;
    if (at === null || !input.current) return;
    caret.current = null;
    input.current.setSelectionRange(at, at);
  });

  // The engine's drawing of the formula, when it reads.
  const requested = useRef(0);
  useEffect(() => {
    if (!parsed.ok || !value.trim()) {
      setDrawing(null);
      return;
    }
    const ask = ++requested.current;
    const scale = Math.max(1, window.devicePixelRatio || 1) * CSS_PX_PER_PT;
    getEngine()
      .formula({ items: [{ t: 'ce', text: value }] }, SIZE, true, scale)
      .then(async (drawn) => {
        const canvas = new OffscreenCanvas(drawn.bitmap.width, drawn.bitmap.height);
        canvas.getContext('2d')?.drawImage(drawn.bitmap, 0, 0);
        drawn.bitmap.close();
        const blob = await canvas.convertToBlob();
        if (ask !== requested.current) return;
        setDrawing((old) => {
          if (old) URL.revokeObjectURL(old.url);
          return { url: URL.createObjectURL(blob), width: drawn.width, height: drawn.height };
        });
      })
      .catch(() => {});
  }, [parsed, value]);

  const insert = (text: string) => {
    const el = input.current;
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? value.length;
    change(value.slice(0, from) + text + value.slice(to), from + text.length);
    el?.focus();
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const el = event.currentTarget;
    const from = el.selectionStart ?? 0;
    const to = el.selectionEnd ?? 0;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (key === 'Enter') {
      event.preventDefault();
      onSave();
    } else if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (mod && (key.toLowerCase() === 'z' || key.toLowerCase() === 'y')) {
      event.preventDefault();
      const h = history.current;
      if (key.toLowerCase() === 'z' && !event.shiftKey) {
        const before = h.past.at(-1);
        if (before === undefined) return;
        history.current = { past: h.past.slice(0, -1), future: [value, ...h.future] };
        caret.current = before.length;
        onChange(before);
      } else {
        const [after, ...rest] = h.future;
        if (after === undefined) return;
        history.current = { past: [...h.past, value], future: rest };
        caret.current = after.length;
        onChange(after);
      }
    } else if (!mod && !event.shiftKey && from === to) {
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        event.preventDefault();
        const at = chemStep(value, from, key === 'ArrowLeft' ? -1 : 1);
        el.setSelectionRange(at, at);
      } else if (key === 'Backspace' && from > 0) {
        event.preventDefault();
        const start = chemStep(value, from, -1);
        change(value.slice(0, start) + value.slice(from), start);
      } else if (key === 'Delete' && from < value.length) {
        event.preventDefault();
        const end = chemStep(value, from, 1);
        change(value.slice(0, from) + value.slice(end), from);
      }
    }
  };

  return (
    <div className="grid gap-2">
      <ChemPalette onInsert={insert} />
      <Input
        ref={input}
        // biome-ignore lint/a11y/noAutofocus: the editor opens to be typed in.
        autoFocus
        aria-label={t('ed.formulaEditor.chemistry', 'Chemistry')}
        aria-describedby={statusId}
        className="font-mono"
        placeholder="2H2 + O2 -> 2H2O"
        value={value}
        spellCheck={false}
        onChange={(event) => {
          const el = event.target;
          change(el.value, el.selectionStart ?? el.value.length);
        }}
        onKeyDown={onKey}
      />
      <div
        className="flex min-h-16 items-center justify-center rounded-md border bg-white p-1"
        data-chem-preview
      >
        {drawing && (
          <img
            src={drawing.url}
            alt={spoken}
            style={{ width: drawing.width * CSS_PX_PER_PT, height: drawing.height * CSS_PX_PER_PT }}
          />
        )}
      </div>
      <p id={statusId} className="text-sm text-fg-muted" data-formula-status>
        {parsed.ok
          ? t('ed.formulaEditor.chemistryFormula', 'Chemistry formula')
          : t('ed.formulaEditor.at', 'At {position}: {message}', {
              position: parsed.error.position + 1,
              message: parsed.error.message,
            })}
      </p>
      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
    </div>
  );
}

function ChemPalette({ onInsert }: { onInsert(text: string): void }) {
  const [tab, setTab] = useState(0);
  const current = CHEM_PALETTE[tab];
  return (
    <div className="grid gap-1" data-formula-palette>
      <div
        role="tablist"
        aria-label={t('ed.formulaEditor.chemistryPalette', 'Chemistry palette')}
        className="flex flex-wrap gap-1"
      >
        {CHEM_PALETTE.map((t, i) => (
          <button
            key={t.name}
            type="button"
            role="tab"
            aria-selected={i === tab}
            className={cn(
              'rounded px-2 py-0.5 text-xs',
              i === tab ? 'bg-secondary font-medium' : 'text-fg-muted hover:bg-muted',
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setTab(i)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={current?.name} className="flex flex-wrap gap-1">
        {current?.periodic ? (
          <PeriodicTable onPick={onInsert} />
        ) : (
          current?.keys.map((key) => (
            <button
              key={key.title}
              type="button"
              title={key.title}
              aria-label={`${key.label}, ${key.title}`}
              className="h-8 min-w-8 rounded border bg-surface px-1.5 text-sm hover:bg-muted"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onInsert(key.insert)}
            >
              {key.label}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** The periodic table picker (spec 14.4): one Tab stop, arrow keys move by cell, Enter inserts. */
function PeriodicTable({ onPick }: { onPick(symbol: string): void }) {
  const [active, setActive] = useState(1);
  const cells = useRef(new Map<number, HTMLButtonElement>());
  const move = (z: number) => {
    setActive(z);
    cells.current.get(z)?.focus();
  };
  return (
    <fieldset
      aria-label={t('ed.formulaEditor.periodicTable', 'Periodic table')}
      className="grid gap-px text-[10px] leading-none"
      style={{ gridTemplateColumns: 'repeat(18, 1.45rem)' }}
      data-periodic-table
    >
      {ELEMENTS.map((symbol, i) => {
        const z = i + 1;
        const [row, col] = elementCell(z);
        return (
          <button
            key={symbol}
            ref={(node) => {
              if (node) cells.current.set(z, node);
              else cells.current.delete(z);
            }}
            type="button"
            tabIndex={z === active ? 0 : -1}
            title={`${symbol}, atomic number ${z}`}
            aria-label={`${symbol}, ${z}`}
            className="flex h-6 flex-col items-center justify-center rounded-sm border bg-surface hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            style={{ gridRow: row, gridColumn: col }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(symbol)}
            onKeyDown={(event) => {
              const step = {
                ArrowLeft: [0, -1],
                ArrowRight: [0, 1],
                ArrowUp: [-1, 0],
                ArrowDown: [1, 0],
              }[event.key];
              if (!step) return;
              event.preventDefault();
              move(elementNear(z, step[0] as number, step[1] as number));
            }}
          >
            {symbol}
          </button>
        );
      })}
    </fieldset>
  );
}
