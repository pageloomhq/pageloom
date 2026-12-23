// The caret, the text selection and the hidden input the editor types through (docs/specs/
// rich-text-editor.md, sections 5 and 6). The input is a textarea at the caret, holding the text of the
// block being edited with the same selection, so input methods, autocorrect, copy and screen readers see
// real text; every change it asks for becomes a command and the textarea is written back from the model.

import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { t } from '../i18n';
import { describeBlock } from './a11y';
import { pastePlainNext, readClipboard, writeClipboard } from './clipboard';
import { echoLook } from './echo-font';
import { formatShortcut } from './format';
import { openLinkEditor, popupKey } from './popups';
import { leaveRunning, useRunning } from './running';
import { useEditor } from './store';
import { cellRange } from './tables';
import { caretBox, selectionRects, type TextIndex } from './text-index';
import { shownText } from './text-view';
import {
  afterTyping,
  caretPlace,
  collapsed,
  displayOf,
  enter,
  erase,
  getComposition,
  getEcho,
  modelOf,
  move,
  ordered,
  runsOf,
  selectAll,
  setComposition,
  subscribeComposition,
  subscribeEcho,
  tab,
  textIndex,
  typeText,
} from './typing';

/** The height of a caret for a type size of 1: Noto Sans' own line. */
const TEXT_HEIGHT = 1.362;

/**
 * The caret. Give it a `key` that changes as it moves: a new element starts its blink over, so that it is
 * never away while the person types or moves it. It inverts what is under it, so it shows on any page
 * colour and in every theme.
 */
function Caret({ style, faint = false }: { style: CSSProperties; faint?: boolean }) {
  // A whole number of device pixels, or it would be thicker in some places than in others.
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round((faint ? 1 : 1.5) * ratio)) / ratio;
  return (
    <div
      data-testid={faint ? 'caret-alt' : 'caret'}
      className={`pl-caret absolute mix-blend-difference ${faint ? 'bg-white/50' : 'bg-white'}`}
      style={{ ...style, width, marginLeft: -width / 2 }}
    />
  );
}

/** Typed text not yet on the engine's page, drawn at the caret (spec section 2, optimistic echo). */
function EchoText({ page, scale, index }: { page: number; scale: number; index: TextIndex }) {
  const echo = useSyncExternalStore(subscribeEcho, getEcho);
  const template = useEditor((state) => state.template);
  if (!echo || !template) return null;
  const box = caretBox(index, echo.block, echo.display);
  if (!box || box.page !== page) return null;
  return (
    <span
      data-testid="echo"
      className="absolute whitespace-pre bg-white text-black"
      style={{
        left: box.x * scale,
        top: box.y * scale,
        height: box.height * scale,
        lineHeight: `${box.height * scale}px`,
        fontSize: (box.height / TEXT_HEIGHT) * scale,
        ...echoLook(
          template,
          modelOf(template, echo.block, echo.display + echo.text.length),
          scale,
        ),
      }}
    >
      {echo.text}
      {/* The caret stands after what was typed, not where the page still ends. */}
      <Caret key={echo.text.length} style={{ left: '100%', top: 0, height: '100%' }} />
    </span>
  );
}

/** What an input method is composing, at the caret with an underline (spec section 5). */
function CompositionText({
  page,
  scale,
  index,
}: {
  page: number;
  scale: number;
  index: TextIndex;
}) {
  const composing = useSyncExternalStore(subscribeComposition, getComposition);
  const template = useEditor((state) => state.template);
  if (!composing?.text || !template) return null;
  const box = caretBox(index, composing.block, composing.display);
  if (!box || box.page !== page) return null;
  return (
    <span
      data-testid="composition"
      className="absolute whitespace-pre bg-white text-black underline decoration-2 underline-offset-2"
      style={{
        left: box.x * scale,
        top: box.y * scale,
        height: box.height * scale,
        lineHeight: `${box.height * scale}px`,
        fontSize: (box.height / TEXT_HEIGHT) * scale,
        ...echoLook(template, modelOf(template, composing.block, composing.display), scale),
      }}
    >
      {composing.text}
    </span>
  );
}

/** The caret and selection drawn on one page. */
export function TextOverlay({
  page,
  scale,
  index,
}: {
  page: number;
  scale: number;
  index: TextIndex;
}) {
  const text = useEditor((state) => state.text);
  const template = useEditor((state) => state.template);
  const composing = useSyncExternalStore(subscribeComposition, getComposition);
  const echo = useSyncExternalStore(subscribeEcho, getEcho);
  if (!text || !template) return null;
  const px = (points: number) => points * scale;
  if (collapsed(text)) {
    const display = displayOf(template, text.focus);
    const found = caretBox(index, text.focus.block, display);
    // Where the direction changes, the caret stands where the arrows brought it; the other place is faint.
    const chosen = found?.alt !== undefined ? caretPlace(text.focus.block, display) : undefined;
    const box =
      found && chosen !== undefined && Math.abs(chosen - found.x) > 0.5
        ? { ...found, x: chosen, alt: found.x }
        : found;
    // Text typed but not on the page yet carries the caret at its end.
    const echoed = echo?.block === text.focus.block && echo.display + echo.text.length === display;
    const shown = box && box.page === page && !composing?.text && !echoed;
    return (
      <>
        <EchoText page={page} scale={scale} index={index} />
        <CompositionText page={page} scale={scale} index={index} />
        {shown && (
          <Caret
            key={`${text.focus.block}:${text.focus.offset}`}
            style={{ left: px(box.x), top: px(box.y), height: px(box.height) }}
          />
        )}
        {/* Where the text changes direction the caret has a second place, drawn fainter. */}
        {shown && box.alt !== undefined && (
          <Caret
            key={`alt:${text.focus.block}:${text.focus.offset}`}
            faint
            style={{ left: px(box.alt), top: px(box.y), height: px(box.height) }}
          />
        )}
      </>
    );
  }
  // A cell selection is drawn by the table tools.
  if (cellRange(template, text)) return null;
  const [from, to] = ordered(text, index);
  const rects = selectionRects(
    index,
    { block: from.block, offset: displayOf(template, from) },
    { block: to.block, offset: displayOf(template, to) },
  ).get(page);
  return (
    <>
      {rects?.map((rect) => (
        <div
          key={`${rect.x}-${rect.y}`}
          data-testid="text-selection"
          className="pl-selection absolute bg-primary/25 mix-blend-multiply"
          style={{
            left: px(rect.x),
            top: px(rect.y),
            width: px(rect.width),
            height: px(rect.height),
          }}
        />
      ))}
    </>
  );
}

/** Keeps the textarea's text and selection equal to the model's. */
function writeBack(area: HTMLTextAreaElement) {
  const { text, template } = useEditor.getState();
  if (!text || !template) return;
  const value = shownText(runsOf(template, text.focus.block) ?? []);
  if (area.value !== value) area.value = value;
  if (text.anchor.block === text.focus.block) {
    const a = displayOf(template, text.anchor);
    const f = displayOf(template, text.focus);
    area.setSelectionRange(Math.min(a, f), Math.max(a, f), a <= f ? 'forward' : 'backward');
  }
}

export function TextInput({
  scroller,
  scale,
  area,
}: {
  scroller: RefObject<HTMLElement | null>;
  scale: number;
  area: RefObject<HTMLTextAreaElement | null>;
}) {
  const text = useEditor((state) => state.text);
  const template = useEditor((state) => state.template);
  const composing = useRef(false);

  // Follow the caret: position, text and selection.
  useLayoutEffect(() => {
    const element = area.current;
    const root = scroller.current;
    if (!element || !root || !text || !template) return;
    const box = caretBox(textIndex(), text.focus.block, displayOf(template, text.focus));
    const page = box && root.querySelector<HTMLElement>(`[data-page="${box.page}"]`);
    if (box && page) {
      const view = root.getBoundingClientRect();
      const rect = page.getBoundingClientRect();
      const left = rect.left - view.left + root.scrollLeft + box.x * scale;
      const top = rect.top - view.top + root.scrollTop + box.y * scale;
      element.style.transform = `translate(${left}px, ${top}px)`;
      // Scrolled into view after every command (section 6).
      const caretTop = rect.top + box.y * scale;
      const caretBottom = caretTop + box.height * scale;
      if (caretTop < view.top + 8) root.scrollTop -= view.top + 8 - caretTop;
      else if (caretBottom > view.bottom - 8) root.scrollTop += caretBottom - (view.bottom - 8);
    }
    if (!composing.current) writeBack(element);
    // Back to the text, unless the person is in another field (the size box, a dialog).
    const active = document.activeElement;
    if (active !== element && (!active || active === document.body || root.contains(active))) {
      element.focus({ preventScroll: true });
    }
  });

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const onBeforeInput = (event: InputEvent) => {
      // The input method's own changes; its text is committed at compositionend.
      if (
        event.isComposing ||
        event.inputType === 'insertCompositionText' ||
        event.inputType === 'deleteCompositionText' ||
        event.inputType === 'insertFromComposition'
      )
        return;
      const data = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
      switch (event.inputType) {
        case 'insertText':
        case 'insertReplacementText':
        case 'insertFromPaste':
        case 'insertFromDrop':
          event.preventDefault();
          if (data) typeText(data);
          // Markdown shortcuts, the `/` menu and the field picker start from typed characters.
          if (event.inputType === 'insertText' && data.length === 1) afterTyping(data);
          return;
        case 'insertParagraph':
          event.preventDefault();
          enter();
          return;
        case 'insertLineBreak':
          event.preventDefault();
          enter(true);
          return;
        case 'deleteContentBackward':
          event.preventDefault();
          erase(-1);
          return;
        case 'deleteContentForward':
          event.preventDefault();
          erase(1);
          return;
        case 'deleteWordBackward':
          event.preventDefault();
          erase(-1, true);
          return;
        case 'deleteWordForward':
          event.preventDefault();
          erase(1, true);
          return;
        case 'deleteByCut':
        case 'deleteContent':
        case 'deleteSoftLineBackward':
        case 'deleteHardLineBackward':
          event.preventDefault();
          erase(-1);
          return;
        case 'historyUndo':
          event.preventDefault();
          useEditor.getState().undo();
          return;
        case 'historyRedo':
          event.preventDefault();
          useEditor.getState().redo();
          return;
        default:
          // Anything else is refused rather than left to change the textarea alone.
          event.preventDefault();
      }
    };
    const onCompositionStart = () => {
      // Composing over a selection replaces it: the selected text goes first, as one step of its own.
      const before = useEditor.getState().text;
      if (before && !collapsed(before)) erase(-1);
      composing.current = true;
      const { text: at, template: now } = useEditor.getState();
      if (at && now)
        setComposition({ block: at.focus.block, display: displayOf(now, at.focus), text: '' });
    };
    const onCompositionUpdate = (event: CompositionEvent) => {
      const current = getComposition();
      if (current) setComposition({ ...current, text: event.data });
    };
    const onCompositionEnd = (event: CompositionEvent) => {
      composing.current = false;
      setComposition(null);
      // The textarea already shows the composed text; the model takes it as one command.
      writeBackAfter(element, event.data);
    };
    const writeBackAfter = (area: HTMLTextAreaElement, data: string) => {
      if (data) typeText(data);
      else writeBack(area);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (composing.current || event.isComposing) return;
      // An open menu or picker takes its keys first.
      if (popupKey(event)) {
        event.preventDefault();
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const word = event.altKey || (event.ctrlKey && !event.metaKey);
      const keys: Record<string, Parameters<typeof move>[0]> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
        Home: 'home',
        End: 'end',
      };
      const key = keys[event.key];
      if (key) {
        event.preventDefault();
        move(key, event.shiftKey, (key === 'left' || key === 'right') && word);
      } else if (event.key === 'Enter' && !mod) {
        // A textarea reports Enter and Shift+Enter alike as a line break: tell them apart here.
        event.preventDefault();
        enter(event.shiftKey);
      } else if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openLinkEditor();
      } else if (formatShortcut(event)) {
        event.preventDefault();
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'v') {
        // Ctrl+Shift+V: the paste that follows is plain text.
        pastePlainNext();
      } else if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectAll();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        if (useRunning.getState().running) {
          // Out of the header or footer, back to the body.
          leaveRunning();
          return;
        }
        const { text, setText } = useEditor.getState();
        setText(null);
        if (text) useEditor.getState().select(text.focus.block);
      } else if (event.key === 'Tab' && !mod && !event.altKey) {
        // List items move a level; elsewhere a tab. The focus stays in the text either way.
        event.preventDefault();
        tab(event.shiftKey);
      }
    };
    // Plain text, HTML and our JSON (spec section 7).
    const onCopy = (event: ClipboardEvent) => {
      event.preventDefault();
      if (event.clipboardData) writeClipboard(event.clipboardData);
    };
    const onCut = (event: ClipboardEvent) => {
      event.preventDefault();
      // No other command while an input method composes (spec section 5).
      if (composing.current) return;
      if (event.clipboardData && writeClipboard(event.clipboardData)) erase(-1);
    };
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      if (composing.current) return;
      if (event.clipboardData) void readClipboard(event.clipboardData);
    };
    element.addEventListener('copy', onCopy);
    element.addEventListener('cut', onCut);
    element.addEventListener('paste', onPaste);
    element.addEventListener('beforeinput', onBeforeInput);
    element.addEventListener('compositionstart', onCompositionStart);
    element.addEventListener('compositionupdate', onCompositionUpdate);
    element.addEventListener('compositionend', onCompositionEnd);
    element.addEventListener('keydown', onKeyDown);
    return () => {
      element.removeEventListener('copy', onCopy);
      element.removeEventListener('cut', onCut);
      element.removeEventListener('paste', onPaste);
      element.removeEventListener('beforeinput', onBeforeInput);
      element.removeEventListener('compositionstart', onCompositionStart);
      element.removeEventListener('compositionupdate', onCompositionUpdate);
      element.removeEventListener('compositionend', onCompositionEnd);
      element.removeEventListener('keydown', onKeyDown);
    };
  }, [area]);

  return (
    <>
      <span id="caret-where" className="sr-only">
        {text && template ? describeBlock(template, text.focus.block) : ''}
      </span>
      <textarea
        ref={area}
        data-testid="text-input"
        data-editor-input
        aria-label={t('ed.textInput.text', 'Text')}
        aria-describedby="caret-where"
        aria-multiline="true"
        autoComplete="off"
        spellCheck={false}
        className="pointer-events-none absolute top-0 left-0 h-4 w-px resize-none overflow-hidden border-0 p-0 text-[16px] leading-none opacity-0 outline-none"
        style={{ display: text ? undefined : 'none' }}
        tabIndex={text ? 0 : -1}
      />
    </>
  );
}
