// The format bar (docs/design/editor.md, "Rich text"; fonts.md, "Font picker"): style, font, size, marks,
// colours, alignment and spacing for the text selection, or for the next typed text at a caret.

import {
  type ListStyle,
  type Marks,
  redactionLabels,
  TEXT_STYLES,
  type TemplateDocument,
} from '@pageloom/core';
import {
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  NativeSelect,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  CaseUpper,
  Check,
  ChevronDown,
  EyeOff,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Languages,
  Link2,
  List,
  ListChecks,
  ListCollapse,
  ListOrdered,
  Minus,
  Plus,
  RemoveFormatting,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
} from 'lucide-react';
import {
  type KeyboardEvent,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
} from 'react';
import { sameValue } from '../engine/same-pages';
import { ApiError, fonts } from '../lib/api';
import { toolbarKey } from './a11y';

// The More fonts dialog loads when first opened: it is not needed to open the studio.
const MoreFonts = lazy(() =>
  import('./more-fonts').then((module) => ({ default: module.MoreFonts })),
);

import { t } from '../i18n';
import {
  libraryFaces,
  type MenuFamily,
  previewFamily,
  recentFonts,
  rememberFont,
  styleSummary,
  useFontFamilies,
} from './font-catalog';
import {
  applyFont,
  applyList,
  applyMarks,
  applyStyle,
  clampSize,
  clearMarks,
  currentFont,
  currentList,
  currentMarks,
  currentParagraph,
  currentSize,
  currentStyle,
  familyOf,
  indent,
  MAX_SIZE,
  MIN_SIZE,
  matchStyle,
  restartNumbering,
  setParagraph,
  stepSize,
  styleName,
  toggle,
  toggleScript,
} from './format';
import { InsertPicture } from './images';
import { openLinkEditor, openRubyEditor } from './popups';
import { useEditor } from './store';
import { TableMenu } from './table-menu';
import { blockById } from './template-index';

/** Puts the focus back in the page's text, after the size box. */
const backToText = () =>
  document.querySelector<HTMLElement>('[data-editor-input]')?.focus({ preventScroll: true });

/** When a menu or dialog closes, the text has the focus again rather than its button. */
const returnFocus = (event: Event) => {
  event.preventDefault();
  backToText();
};

/** Keeps the focus in the page's text while a button is pressed. */
const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

function Tool({
  label,
  pressed,
  onPress,
  disabled,
  className,
  children,
}: {
  label: string;
  pressed?: boolean;
  onPress(): void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      {...(pressed !== undefined && { 'aria-pressed': pressed })}
      className={cn('size-7', pressed && 'bg-primary/10 text-primary', className)}
      onMouseDown={keepFocus}
      onClick={onPress}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />;

/** The editor's state the bar shows; it re-renders when any of it changes. */
function useFormatState() {
  useEditor((state) => state.version);
  useEditor((state) => state.text);
  useEditor((state) => state.pending);
  useEditor((state) => state.selection);
  return useEditor.getState().template;
}

function StyleMenu({ template, disabled }: { template: TemplateDocument; disabled: boolean }) {
  const style = currentStyle(template);
  const own = Object.keys(template.styles ?? {}).filter(
    (name) => !(TEXT_STYLES as readonly string[]).includes(name),
  );
  const canMatch = style !== null && (style !== 'Normal' || !!template.styles?.Normal);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button variant="outline" size="sm" className="w-28 justify-between rounded-full px-3">
          {/* The name includes what the button shows (WCAG 2.5.3). */}
          <span className="sr-only">{t('ed.formatBar.textStyle', 'Text style:')} </span>
          <span className="truncate">{style ? styleName(style) : ' '}</span>
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus} className="max-h-96 overflow-auto">
        <DropdownMenuRadioGroup value={style ?? ''} onValueChange={applyStyle}>
          {[...TEXT_STYLES, ...own].map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {styleName(name)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!canMatch} onSelect={matchStyle}>
          {t('ed.formatBar.updateStyleToMatch', 'Update “{style}” to match', {
            style: style ? styleName(style) : t('ed.formatBar.style', 'style'),
          })}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FamilyItem({ family, current }: { family: MenuFamily; current: string | undefined }) {
  const css = previewFamily(family);
  return (
    <DropdownMenuItem
      onSelect={() => {
        rememberFont(family.family);
        applyFont(family.family, family.builtin);
      }}
    >
      <Check className={cn(family.family === current ? 'opacity-100' : 'opacity-0')} aria-hidden />
      <span style={css ? { fontFamily: `"${css}", system-ui` } : undefined}>{family.family}</span>
    </DropdownMenuItem>
  );
}

function FontMenu({
  template,
  workspaceId,
  disabled,
}: {
  template: TemplateDocument;
  workspaceId: string;
  disabled: boolean;
}) {
  const { families, brand, query } = useFontFamilies(workspaceId);
  const [more, setMore] = useState(false);
  const font = currentFont(template);
  const current = font === null ? undefined : familyOf(template, font);
  const known = new Map(families.map((family) => [family.family, family]));
  const recent = recentFonts()
    .map((name) => known.get(name))
    .filter(Boolean) as MenuFamily[];
  const shown = current ? known.get(current) : undefined;
  const css = shown && previewFamily(shown);
  return (
    <>
      {/* Fonts uploaded elsewhere since the list was read show up when the menu opens. */}
      <DropdownMenu modal={false} onOpenChange={(open) => open && void query.refetch()}>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <Button
            variant="outline"
            size="sm"
            className="mx-1 w-32 justify-between rounded-full px-3"
          >
            <span className="sr-only">{t('ed.formatBar.font', 'Font:')} </span>
            <span
              className="truncate"
              style={css ? { fontFamily: `"${css}", system-ui` } : undefined}
            >
              {current ?? ' '}
            </span>
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent onCloseAutoFocus={returnFocus} className="max-h-96 w-56 overflow-auto">
          <DropdownMenuItem onSelect={() => setMore(true)}>
            {t('ed.formatBar.moreFonts', 'More fonts…')}
          </DropdownMenuItem>
          {brand.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('ed.formatBar.brand', 'Brand')}</DropdownMenuLabel>
              {brand.map((family) => (
                <FamilyItem key={`b:${family.family}`} family={family} current={current} />
              ))}
            </>
          )}
          {recent.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('ed.formatBar.recent', 'Recent')}</DropdownMenuLabel>
              {recent.map((family) => (
                <FamilyItem key={`r:${family.family}`} family={family} current={current} />
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t('ed.formatBar.myFonts', 'My fonts')}</DropdownMenuLabel>
          {families.map((family) => (
            <FamilyItem key={family.family} family={family} current={current} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {more && (
        <Suspense fallback={null}>
          <MoreFonts
            open
            onOpenChange={setMore}
            workspaceId={workspaceId}
            onCloseAutoFocus={returnFocus}
          />
        </Suspense>
      )}
    </>
  );
}

function SizeControl({ template, disabled }: { template: TemplateDocument; disabled: boolean }) {
  const size = currentSize(template);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (size === null ? '' : String(size));
  const apply = (value: number) => {
    setDraft(null);
    if (Number.isFinite(value)) applyMarks({ size: clampSize(value) });
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      apply(Number(event.currentTarget.value));
      backToText();
    } else if (event.key === 'Escape') {
      setDraft(null);
      backToText();
    }
  };
  return (
    <fieldset
      className="m-0 flex h-7 items-center rounded-full border bg-surface p-0"
      aria-label={t('ed.formatBar.fontSize', 'Font size')}
    >
      <Tool
        label={t('ed.formatBar.decreaseFontSize', 'Decrease font size')}
        className="size-6 rounded-full"
        disabled={disabled || (size ?? MIN_SIZE + 1) <= MIN_SIZE}
        onPress={() => apply(stepSize(size ?? 11, -1))}
      >
        <Minus />
      </Tool>
      <Input
        aria-label={t('ed.formatBar.size', 'Size')}
        inputMode="decimal"
        className="h-6 w-9 rounded-sm border-0 bg-transparent px-0 text-center text-sm"
        disabled={disabled}
        value={shown}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKey}
        onBlur={() => setDraft(null)}
      />
      <Tool
        label={t('ed.formatBar.increaseFontSize', 'Increase font size')}
        className="size-6 rounded-full"
        disabled={disabled || (size ?? 0) >= MAX_SIZE}
        onPress={() => apply(stepSize(size ?? 11, 1))}
      >
        <Plus />
      </Tool>
    </fieldset>
  );
}

const COLOURS = [
  '#000000',
  '#434343',
  '#666666',
  '#999999',
  '#b7b7b7',
  '#ffffff',
  '#980000',
  '#ff0000',
  '#ff9900',
  '#ffff00',
  '#00ff00',
  '#00ffff',
  '#4a86e8',
  '#0000ff',
  '#9900ff',
  '#ff00ff',
  '#e6b8af',
  '#f4cccc',
  '#fce5cd',
  '#fff2cc',
  '#d9ead3',
  '#d0e0e3',
  '#c9daf8',
  '#cfe2f3',
];

function ColourMenu({
  label,
  mark,
  value,
  none,
  disabled,
  children,
}: {
  label: string;
  mark: 'color' | 'highlight';
  value: string | undefined;
  none: string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          title={label}
          className="size-7 flex-col gap-0"
        >
          {children}
          <span className="h-0.5 w-4 rounded" style={{ background: value ?? 'transparent' }} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus} className="w-56">
        <DropdownMenuItem onSelect={() => applyMarks({ [mark]: null })}>{none}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <fieldset
          className="m-0 grid grid-cols-6 gap-1 border-0 p-1"
          aria-label={`${label} swatches`}
        >
          {COLOURS.map((colour) => (
            <DropdownMenuItem
              key={colour}
              aria-label={colour}
              className="size-7 justify-center rounded-sm border p-0"
              style={{ background: colour }}
              onSelect={() => applyMarks({ [mark]: colour })}
            >
              {value === colour && (
                <Check className="mix-blend-difference text-white" aria-hidden />
              )}
            </DropdownMenuItem>
          ))}
        </fieldset>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Labels offered even before a template uses them (adr/0216). */
const REDACTION_LABELS = ['pii', 'confidential'];

/**
 * Marks the selected text for redaction under a label: a PDF made with that label shows a black bar
 * in its place (adr/0216). The text stays as it is in the editor and in other PDFs.
 */
function RedactMenu({
  template,
  value,
  disabled,
}: {
  template: TemplateDocument;
  value: string | undefined;
  disabled: boolean;
}) {
  const label = t('ed.formatBar.redaction', 'Redaction');
  const labels = [...new Set([...REDACTION_LABELS, ...redactionLabels(template)])];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          title={
            value ? t('ed.formatBar.redactedAs', 'Redacted as “{label}”', { label: value }) : label
          }
          aria-pressed={value !== undefined}
          className={cn('size-7', value !== undefined && 'bg-primary/10 text-primary')}
        >
          <EyeOff />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus} className="w-64">
        <DropdownMenuLabel className="font-normal text-xs">
          {t(
            'ed.formatBar.redactionHelp',
            'A PDF made with this label shows a black bar here, and none of the text.',
          )}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value ?? ''}
          onValueChange={(next) => applyMarks({ redact: next === '' ? null : next })}
        >
          <DropdownMenuRadioItem value="">
            {t('ed.formatBar.notRedacted', 'Not redacted')}
          </DropdownMenuRadioItem>
          {labels.map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NumberedList({ pressed, disabled }: { pressed: boolean; disabled: boolean }) {
  return (
    <div className="flex items-center">
      <Tool
        label={t('ed.formatBar.numberedList', 'Numbered list')}
        pressed={pressed}
        onPress={() => applyList('number')}
        disabled={disabled}
      >
        <ListOrdered />
      </Tool>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild disabled={disabled || !pressed}>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-4"
            aria-label={t('ed.formatBar.numberingOptions', 'Numbering options')}
          >
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent onCloseAutoFocus={returnFocus}>
          <DropdownMenuItem onSelect={() => restartNumbering(1)}>
            {t('ed.formatBar.restartNumbering', 'Restart numbering')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => restartNumbering(null)}>
            {t('ed.formatBar.continuePreviousList', 'Continue previous list')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const SPACINGS = [1, 1.15, 1.5, 2];

function SpacingMenu({
  paragraph,
  disabled,
}: {
  paragraph: Record<string, unknown>;
  disabled: boolean;
}) {
  const line = (paragraph.lineHeight as number | undefined) ?? null;
  const before = paragraph.spaceBefore !== undefined;
  const after = paragraph.spaceAfter !== undefined;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t('ed.formatBar.lineAndParagraphSpacing', 'Line and paragraph spacing')}
          title={t('ed.formatBar.lineAndParagraphSpacing', 'Line and paragraph spacing')}
        >
          <ListCollapse />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus}>
        <DropdownMenuRadioGroup
          value={line === null ? '' : String(line)}
          onValueChange={(value) => setParagraph({ lineHeight: Number(value) })}
        >
          {SPACINGS.map((value) => (
            <DropdownMenuRadioItem key={value} value={String(value)}>
              {value === 1
                ? t('ed.formatBar.single', 'Single')
                : value === 2
                  ? t('ed.formatBar.double', 'Double')
                  : value}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setParagraph({ spaceBefore: before ? null : 12 })}>
          {before
            ? t('ed.formatBar.removeSpaceBeforeParagraph', 'Remove space before paragraph')
            : t('ed.formatBar.addSpaceBeforeParagraph', 'Add space before paragraph')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setParagraph({ spaceAfter: after ? null : 12 })}>
          {after
            ? t('ed.formatBar.removeSpaceAfterParagraph', 'Remove space after paragraph')
            : t('ed.formatBar.addSpaceAfterParagraph', 'Add space after paragraph')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ALIGNS = [
  { value: 'start', label: t('ed.formatBar.alignLeft', 'Align left'), icon: AlignLeft },
  { value: 'center', label: t('ed.formatBar.centre', 'Centre'), icon: AlignCenter },
  { value: 'end', label: t('ed.formatBar.alignRight', 'Align right'), icon: AlignRight },
  { value: 'justify', label: t('ed.formatBar.justify', 'Justify'), icon: AlignJustify },
] as const;

// The buttons are drawn again only when what they show changes, not for every typed character.
const MarkTools = memo(function MarkTools({
  marks,
  disabled,
}: {
  marks: Marks;
  disabled: boolean;
}) {
  return (
    <>
      <Tool
        label={t('ed.formatBar.bold', 'Bold')}
        pressed={marks.bold === true}
        onPress={() => toggle('bold')}
        disabled={disabled}
      >
        <Bold />
      </Tool>
      <Tool
        label={t('ed.formatBar.italic', 'Italic')}
        pressed={marks.italic === true}
        onPress={() => toggle('italic')}
        disabled={disabled}
      >
        <Italic />
      </Tool>
      <Tool
        label={t('ed.formatBar.underline', 'Underline')}
        pressed={marks.underline === true}
        onPress={() => toggle('underline')}
        disabled={disabled}
      >
        <Underline />
      </Tool>
      <Tool
        label={t('ed.formatBar.strikethrough', 'Strikethrough')}
        pressed={marks.strike === true}
        onPress={() => toggle('strike')}
        disabled={disabled}
      >
        <Strikethrough />
      </Tool>
      <Tool
        className="max-[1679px]:hidden"
        label={t('ed.formatBar.superscript', 'Superscript')}
        pressed={marks.script === 'super'}
        onPress={() => toggleScript('super')}
        disabled={disabled}
      >
        <Superscript />
      </Tool>
      <Tool
        className="max-[1679px]:hidden"
        label={t('ed.formatBar.subscript', 'Subscript')}
        pressed={marks.script === 'sub'}
        onPress={() => toggleScript('sub')}
        disabled={disabled}
      >
        <Subscript />
      </Tool>
      <ColourMenu
        label={t('ed.formatBar.textColour', 'Text colour')}
        mark="color"
        value={marks.color}
        none="Automatic"
        disabled={disabled}
      >
        <Baseline />
      </ColourMenu>
      <ColourMenu
        label={t('ed.formatBar.highlightColour', 'Highlight colour')}
        mark="highlight"
        value={marks.highlight}
        none="None"
        disabled={disabled}
      >
        <Highlighter />
      </ColourMenu>
    </>
  );
}, sameValue);

const BlockTools = memo(function BlockTools({
  paragraph,
  list,
  inText,
  disabled,
  workspaceId,
}: {
  paragraph: Record<string, unknown>;
  list: ListStyle | undefined;
  inText: boolean;
  disabled: boolean;
  workspaceId: string;
}) {
  const align = (paragraph.align as string | undefined) ?? 'start';
  return (
    <>
      <Divider />
      {ALIGNS.map(({ value, label, icon: Icon }) => (
        <Tool
          key={value}
          label={label}
          pressed={align === value}
          onPress={() => setParagraph({ align: value === 'start' ? null : value })}
          disabled={disabled}
        >
          <Icon />
        </Tool>
      ))}
      <SpacingMenu paragraph={paragraph} disabled={disabled} />
      <Tool
        className="max-[1679px]:hidden"
        label={t('ed.formatBar.dropCap', 'Drop cap')}
        pressed={paragraph.dropCap !== undefined}
        onPress={() =>
          setParagraph({ dropCap: paragraph.dropCap === undefined ? { lines: 3 } : null })
        }
        disabled={disabled || list !== undefined}
      >
        <CaseUpper />
      </Tool>
      <Divider />
      <Tool
        label={t('ed.formatBar.bulletedList', 'Bulleted list')}
        pressed={list?.kind === 'bullet'}
        onPress={() => applyList('bullet')}
        disabled={disabled}
      >
        <List />
      </Tool>
      <NumberedList pressed={list?.kind === 'number'} disabled={disabled} />
      <Tool
        label={t('ed.formatBar.checklist', 'Checklist')}
        pressed={list?.kind === 'check'}
        onPress={() => applyList('check')}
        disabled={disabled}
      >
        <ListChecks />
      </Tool>
      <Tool
        label={t('ed.formatBar.decreaseIndent', 'Decrease indent')}
        onPress={() => indent(-1)}
        disabled={disabled || !list}
      >
        <IndentDecrease className="rtl:-scale-x-100" />
      </Tool>
      <Tool
        label={t('ed.formatBar.increaseIndent', 'Increase indent')}
        onPress={() => indent(1)}
        disabled={disabled || !list}
      >
        <IndentIncrease className="rtl:-scale-x-100" />
      </Tool>
      <Divider />
      <Tool
        label={t('ed.formatBar.insertLink', 'Insert link')}
        onPress={openLinkEditor}
        disabled={!inText}
      >
        <Link2 />
      </Tool>
      <Tool
        className="max-[1679px]:hidden"
        label={t('ed.formatBar.ruby', 'Ruby (reading above the text)')}
        onPress={openRubyEditor}
        disabled={!inText}
      >
        <Languages />
      </Tool>
      <TableMenu disabled={!inText} />
      <InsertPicture workspaceId={workspaceId} disabled={!inText} />
      <Divider />
      <Tool
        label={t('ed.formatBar.clearFormatting', 'Clear formatting')}
        onPress={clearMarks}
        disabled={disabled}
      >
        <RemoveFormatting />
      </Tool>
    </>
  );
}, sameValue);

/** Blocks the text tools do nothing for. */
const NO_TEXT: ReadonlySet<string> = new Set([
  'image',
  'chart',
  'qr',
  'barcode',
  'shape',
  'horizontalRule',
  'pageBreak',
  'sectionBreak',
  'formula',
  'signature',
]);

/** The rarer tools leave a narrow bar; the Format menu always has them. */
export function FormatBar({ workspaceId }: { workspaceId: string }) {
  const template = useFormatState();
  const fontProblem = useEditor((state) => state.fontProblem);
  if (!template) return null;
  const { text, selection } = useEditor.getState();
  // A picture or a chart has no text for these tools.
  const chosen = selection ? blockById(template, selection)?.t : undefined;
  const disabled = !text && (chosen === undefined || NO_TEXT.has(chosen));
  const marks = currentMarks(template);
  const paragraph = currentParagraph(template);
  const list = currentList(template);
  return (
    <div
      role="toolbar"
      data-format-bar
      data-region="Formatting"
      aria-label={t('ed.formatBar.formatting', 'Formatting')}
      onKeyDown={toolbarKey}
      className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5"
    >
      <StyleMenu template={template} disabled={disabled} />
      <FontMenu template={template} workspaceId={workspaceId} disabled={disabled} />
      <SizeControl template={template} disabled={disabled} />
      <Divider />
      <MarkTools marks={marks} disabled={disabled} />
      <RedactMenu template={template} value={marks.redact} disabled={disabled} />
      <BlockTools
        paragraph={paragraph}
        list={list}
        inText={text !== null}
        disabled={disabled}
        workspaceId={workspaceId}
      />
      {fontProblem.length > 0 && (
        <span role="status" className="ms-2 text-sm text-fg-muted">
          {t(
            'ed.formatBar.couldNotLoadShown',
            'Could not load {join}; shown in the default font.',
            { join: fontProblem.join(', ') },
          )}
        </span>
      )}
    </div>
  );
}
