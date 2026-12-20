// The header and footer options bar and the frame around the header or footer being edited
// (docs/design/pagination.md, "Editing headers and footers").
import {
  deleteText,
  insertInline,
  insertText,
  type NumberScope,
  type NumberStyle,
  type Run,
  type RunningArea,
  setHeaderDistance,
  setPageNumbering,
  type TemplateDocument,
} from '@pageloom/core';
import {
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '@pageloom/ui';
import { ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { focusText } from './a11y';
import { pageMarginsOf } from './page-setup';
import {
  copyFromDefault,
  effectiveSet,
  leaveRunning,
  type Running,
  removeVariant,
  runningLabel,
  runningPages,
  setLinked,
  toggleVariant,
  useRunning,
  variantBlocks,
} from './running';
import { useEditor } from './store';
import { ordered, subscribeIndex, textIndex } from './typing';
import { toPoints, toUnit } from './units';

const RUNNING_BOX = /\.(header|footer)\.(default|first|even|last)$/;

/** The header or footer box drawn on a page, in points. */
function runningBox(page: PageInfo, area: RunningArea) {
  return page.boxes.find((box) => RUNNING_BOX.exec(box.id)?.[1] === area);
}

/** Header and footer default distance from the page edge, as the engine sets it. */
const DISTANCE = 36;

/** The header or footer a point of a page stands in: its box, or the margin above or below the body. */
export function runningZone(
  template: TemplateDocument,
  pages: readonly PageInfo[],
  index: number,
  x: number,
  y: number,
): RunningArea | null {
  const page = pages[index];
  if (!page || x < 0 || x > page.width) return null;
  for (const area of ['header', 'footer'] as const) {
    const box = runningBox(page, area);
    if (box && y >= box.y && y <= box.y + box.height) return area;
  }
  const margins = pageMarginsOf(template, page.section);
  if (y < margins.top) return 'header';
  if (y > page.height - margins.bottom) return 'footer';
  return null;
}

/** Where the header or footer stands on a page: its box, or the margin when it has none. */
function zoneRect(template: TemplateDocument, page: PageInfo, area: RunningArea) {
  const box = runningBox(page, area);
  const margins = pageMarginsOf(template, page.section);
  if (area === 'header') {
    const bottom = Math.max(margins.top, box ? box.y + box.height : 0);
    return { top: 0, bottom };
  }
  const top = Math.min(page.height - margins.bottom, box ? box.y : page.height);
  return { top, bottom: page.height };
}

/** While a header or footer is edited: the body dimmed, the area outlined and named. */
export function RunningFrame({
  page,
  index,
  running,
  scale,
}: {
  page: PageInfo;
  index: number;
  running: Running;
  scale: number;
}) {
  const template = useEditor((state) => state.template);
  if (!template) return null;
  const header = zoneRect(template, page, 'header');
  const footer = zoneRect(template, page, 'footer');
  const edited = index === running.page ? zoneRect(template, page, running.area) : null;
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="running-frame">
      <div
        className="absolute inset-x-0 bg-white/60"
        data-testid="body-dim"
        style={{ top: header.bottom * scale, height: (footer.top - header.bottom) * scale }}
      />
      {edited && (
        <div
          className="absolute inset-x-0 border-primary border-y border-dashed"
          data-testid="running-outline"
          style={{ top: edited.top * scale, height: (edited.bottom - edited.top) * scale }}
        >
          <span
            className={cn(
              'absolute left-2 rounded-sm bg-primary px-1.5 py-0.5 text-[11px] text-primary-fg',
              running.area === 'header' ? '-bottom-5' : '-top-5',
            )}
          >
            {runningLabel(running)}
          </span>
        </div>
      )}
    </div>
  );
}

/** Puts a page number, page count, running title or date at the caret, in place of a selection. */
function insertAtCaret(run: Exclude<Run, { r: 'text' } | { r: 'field' }>) {
  const { template, text, run: change, setText } = useEditor.getState();
  if (!template || !text) return;
  const [from, to] = ordered(text);
  const block = from.block;
  const end = to.block === block ? to.offset : from.offset;
  const ok = change((t) => {
    const cleared =
      end > from.offset ? deleteText(t, { target: { block }, from: from.offset, to: end }) : t;
    return insertInline(cleared, { target: { block }, at: from.offset, run });
  });
  if (ok) {
    const caret = { block, offset: from.offset + 1 };
    setText({ anchor: caret, focus: caret }, false, true);
  }
  focusText();
}

const STYLES: { value: NumberStyle; label: string }[] = [
  { value: '1', label: '1, 2, 3' },
  { value: 'i', label: 'i, ii, iii' },
  { value: 'I', label: 'I, II, III' },
  { value: 'a', label: 'a, b, c' },
  { value: 'A', label: 'A, B, C' },
];

function InsertMenu() {
  const [style, setStyle] = useState<NumberStyle>('1');
  const [scope, setScope] = useState<NumberScope>('document');
  const number = (r: 'pageNumber' | 'pageCount') =>
    ({
      r,
      ...(style !== '1' && { format: style }),
      ...(scope !== 'document' && { scope }),
    }) as const;
  const text = (value: string) => value;
  const pageOf = () => {
    const { template, text: at, run, setText } = useEditor.getState();
    if (!template || !at) return;
    const [from] = ordered(at);
    // "Page X of Y": the words, the number, the words, the count, as one step.
    const ok = run((t) => {
      let next = t;
      let offset = from.offset;
      const parts = [text('Page '), number('pageNumber'), text(' of '), number('pageCount')];
      for (const part of parts) {
        const target = { block: from.block };
        if (typeof part === 'string') {
          next = insertText(next, { target, at: offset, text: part });
          offset += part.length;
        } else {
          next = insertInline(next, { target, at: offset, run: part });
          offset += 1;
        }
      }
      return next;
    });
    if (ok) {
      const caret = { block: from.block, offset: from.offset + 'Page  of '.length + 2 };
      setText({ anchor: caret, focus: caret }, false, true);
    }
    focusText();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {t('ed.runningBar.insert', 'Insert')} <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
        <DropdownMenuItem onSelect={() => insertAtCaret(number('pageNumber'))}>
          {t('ed.runningBar.pageNumber', 'Page number')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={pageOf}>
          {t('ed.runningBar.pageXOfY', 'Page X of Y')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => insertAtCaret(number('pageCount'))}>
          {t('ed.runningBar.pageCount', 'Page count')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => insertAtCaret({ r: 'runningTitle', level: 1 })}>
          {t('ed.runningBar.runningTitleHeading1', 'Running title (heading 1)')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => insertAtCaret({ r: 'runningTitle', level: 2 })}>
          {t('ed.runningBar.runningTitleHeading2', 'Running title (heading 2)')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => insertAtCaret({ r: 'now', format: { type: 'date', dateStyle: 'long' } })}
        >
          {t('ed.runningBar.date', 'Date')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            const { text: at, setPopup } = useEditor.getState();
            if (!at) return;
            const [from] = ordered(at);
            setPopup({ kind: 'field', block: from.block, from: from.offset, replace: false });
            focusText();
          }}
        >
          {t('ed.runningBar.dataField', 'Data field…')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('ed.runningBar.numberStyle', 'Number style')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={style} onValueChange={(v) => setStyle(v as NumberStyle)}>
          {STYLES.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value}>
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuLabel>{t('ed.runningBar.countPagesOf', 'Count pages of')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={scope} onValueChange={(v) => setScope(v as NumberScope)}>
          <DropdownMenuRadioItem value="document">
            {t('ed.runningBar.theDocument', 'The document')}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="section">
            {t('ed.runningBar.theSection', 'The section')}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="record">
            {t('ed.runningBar.eachRecord', 'Each record')}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Option({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <span className="flex items-center gap-1.5">
      <Checkbox id={id} checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
    </span>
  );
}

/** The options bar shown while a header or footer is edited. */
export function RunningBar() {
  const running = useRunning((state) => state.running);
  const template = useEditor((state) => state.template);
  const unit = useEditor((state) => state.unit);
  // Laid out again after each change: the area's height is read from the pages.
  useSyncExternalStore(subscribeIndex, textIndex);
  const gone = running && template ? !variantBlocks(template, running)?.length : false;
  useEffect(() => {
    // Undo took away what was being edited.
    if (gone) leaveRunning();
  }, [gone]);
  if (!running || !template) return null;
  const sectionIndex = template.sections.findIndex((s) => s.id === running.section);
  const set = effectiveSet(template, sectionIndex, running.area);
  const page = template.sections[sectionIndex]?.page;
  const key = running.area === 'header' ? 'headerDistance' : 'footerDistance';
  const distance = page?.[key] ?? DISTANCE;
  const linked = sectionIndex > 0 && template.sections[sectionIndex]?.linkToPrevious !== false;
  const area =
    running.area === 'header'
      ? t('ed.runningBar.headerWord', 'header')
      : t('ed.runningBar.footerWord', 'footer');
  const shown = runningPages()[running.page];
  const box = shown && runningBox(shown, running.area);
  const tall = shown && box ? box.height > shown.height * 0.4 : false;
  const section = template.sections[sectionIndex];
  const restart = section?.numbering === 'section' || section?.numbering === 'record';
  return (
    <div
      role="toolbar"
      aria-label={t('ed.runningBar.headerAndFooterOptions', 'Header and footer options')}
      data-region="running"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-surface px-3 py-1.5"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
          event.stopPropagation();
          leaveRunning();
        }
      }}
    >
      <strong className="text-sm" data-testid="running-label">
        {runningLabel(running)}
      </strong>
      <Option
        label={t('ed.runningBar.differentFirstPage', 'Different first page')}
        checked={set.first !== undefined}
        onChange={(on) => toggleVariant('first', on)}
      />
      <Option
        label={t('ed.runningBar.differentOddAndEven', 'Different odd and even pages')}
        checked={set.even !== undefined}
        onChange={(on) => toggleVariant('even', on)}
      />
      <Option
        label={t('ed.runningBar.differentLastPage', 'Different last page')}
        checked={set.last !== undefined}
        onChange={(on) => toggleVariant('last', on)}
      />
      {sectionIndex > 0 && (
        <Option
          label={t('ed.runningBar.linkToPreviousSection', 'Link to previous section')}
          checked={linked}
          onChange={setLinked}
        />
      )}
      <span className="flex items-center gap-1.5 text-sm">
        <span aria-hidden>{t('ed.runningBar.distanceFromEdge', 'Distance from edge')}</span>
        <Input
          type="number"
          min={0}
          step={unit === 'pt' ? 1 : 0.5}
          className="h-8 w-20"
          aria-label={t('ed.runningBar.distanceOf', '{area} distance from edge, {unit}', {
            area:
              running.area === 'header'
                ? t('ed.runningBar.header', 'Header')
                : t('ed.runningBar.footer', 'Footer'),
            unit,
          })}
          key={`${running.section}-${area}-${distance}-${unit}`}
          defaultValue={Number(toUnit(distance, unit).toFixed(2))}
          onBlur={(event) => {
            const value = Number(event.target.value);
            if (!Number.isFinite(value) || value < 0) return;
            useEditor.getState().run((t) =>
              setHeaderDistance(t, {
                section: running.section,
                area: running.area,
                distance: Math.round(toPoints(value, unit) * 100) / 100,
              }),
            );
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </span>
      <span className="flex items-center gap-1.5 text-sm">
        <span aria-hidden>{t('ed.runningBar.startNumberingAt', 'Start numbering at')}</span>
        <Input
          type="number"
          min={0}
          step={1}
          placeholder={t('ed.runningBar.continue', 'Continue')}
          className="h-8 w-24"
          aria-label={t('ed.runningBar.startThisSectionS', "Start this section's page numbers at")}
          key={`${running.section}-${restart ? section?.firstNumber : ''}`}
          defaultValue={restart ? (section?.firstNumber ?? 1) : ''}
          onBlur={(event) => {
            const raw = event.target.value.trim();
            const value = Number(raw);
            if (raw !== '' && (!Number.isInteger(value) || value < 0)) return;
            useEditor
              .getState()
              .run((t) =>
                setPageNumbering(
                  t,
                  raw === ''
                    ? { section: running.section }
                    : { section: running.section, numbering: 'section', firstNumber: value },
                ),
              );
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </span>
      <InsertMenu />
      {tall && (
        <span
          role="alert"
          className="rounded-sm bg-warning/30 px-1.5 text-sm"
          data-testid="running-tall"
        >
          {t('ed.runningBar.theTakesMoreThan', 'The {area} takes more than 40% of the page.', {
            area,
          })}
        </span>
      )}
      {running.variant !== 'default' && (
        <Button variant="ghost" size="sm" onClick={copyFromDefault}>
          {t('ed.runningBar.copyFromDefault', 'Copy from default')}
        </Button>
      )}
      <span className="flex-1" />
      <Button variant="ghost" size="sm" onClick={removeVariant}>
        {t('ed.runningBar.remove', 'Remove {area}', { area })}
      </Button>
      <Button variant="outline" size="sm" onClick={leaveRunning}>
        <X aria-hidden /> {t('ed.runningBar.close', 'Close')}
      </Button>
    </div>
  );
}
