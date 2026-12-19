// The format bar (docs/design/editor.md, "Rich text"; fonts.md, "Font picker"): style, font, size, marks,
// colours, alignment and spacing for the text selection, or for the next typed text at a caret.

import { TEXT_STYLES, type TemplateDocument } from '@pageloom/core';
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
  Check,
  ChevronDown,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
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
import { type KeyboardEvent, type ReactNode, useEffect, useState } from 'react';
import { ApiError, fonts } from '../lib/api';
import { toolbarKey } from './a11y';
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
  toggle,
  toggleScript,
} from './format';
import { InsertPicture } from './images';
import { openLinkEditor } from './popups';
import { useEditor } from './store';
import { TableMenu } from './table-menu';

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
  children,
}: {
  label: string;
  pressed?: boolean;
  onPress(): void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      {...(pressed !== undefined && { 'aria-pressed': pressed })}
      className={cn(pressed && 'bg-surface-muted text-primary')}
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
        <Button variant="ghost" size="sm" className="w-32 justify-between">
          {/* The name includes what the button shows (WCAG 2.5.3). */}
          <span className="sr-only">Text style: </span>
          <span className="truncate">{style ?? ' '}</span>
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus} className="max-h-96 overflow-auto">
        <DropdownMenuRadioGroup value={style ?? ''} onValueChange={applyStyle}>
          {[...TEXT_STYLES, ...own].map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!canMatch} onSelect={matchStyle}>
          Update “{style ?? 'style'}” to match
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
  const { families, query } = useFontFamilies(workspaceId);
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
          <Button variant="ghost" size="sm" className="w-36 justify-between">
            <span className="sr-only">Font: </span>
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
          <DropdownMenuItem onSelect={() => setMore(true)}>More fonts…</DropdownMenuItem>
          {recent.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Recent</DropdownMenuLabel>
              {recent.map((family) => (
                <FamilyItem key={`r:${family.family}`} family={family} current={current} />
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>My fonts</DropdownMenuLabel>
          {families.map((family) => (
            <FamilyItem key={family.family} family={family} current={current} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <MoreFonts open={more} onOpenChange={setMore} workspaceId={workspaceId} />
    </>
  );
}

const CATEGORIES = ['serif', 'sans-serif', 'display', 'handwriting', 'monospace'];
const SCRIPTS = [
  'latin',
  'latin-ext',
  'cyrillic',
  'greek',
  'arabic',
  'hebrew',
  'devanagari',
  'bengali',
  'tamil',
  'telugu',
  'thai',
  'vietnamese',
];

/** Search Google Fonts and keep My fonts (fonts.md, "More fonts dialog"). */
function MoreFonts({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  workspaceId: string;
}) {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [script, setScript] = useState('');
  const [sort, setSort] = useState<'popularity' | 'alpha'>('popularity');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const client = useQueryClient();
  const { workspace } = useFontFamilies(workspaceId);
  const mine = new Map(workspace.map((family) => [family.family, family]));
  const library = useQuery({
    queryKey: ['font-library', workspaceId, debounced, category, script, sort],
    queryFn: () =>
      fonts.library(workspaceId, {
        ...(debounced && { q: debounced }),
        ...(category && { category }),
        ...(script && { script }),
        sort,
        limit: 50,
      }),
    enabled: open,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['fonts', workspaceId] });
  const add = useMutation({
    mutationFn: (family: string) => fonts.add(workspaceId, family),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (family: string) => {
      for (const face of mine.get(family)?.faces ?? []) await fonts.remove(workspaceId, face.id);
    },
    onSettled: refresh,
  });
  const problem = (error: unknown) =>
    error instanceof ApiError && (error.code === 'FONT_LIBRARY_UNAVAILABLE' || error.status === 503)
      ? 'The Google Fonts library is not set up for this server. Uploaded fonts still work.'
      : error instanceof ApiError && error.code === 'FONT_IN_USE'
        ? 'A published template uses this font, so it stays in My fonts.'
        : (error as Error)?.message;
  const failure = library.error ?? add.error ?? remove.error;
  const lower = debounced.toLowerCase();
  const ownMatches = workspace.filter(
    (family) => !lower || family.family.toLowerCase().includes(lower),
  );
  const rows = [
    ...ownMatches
      .filter((family) => !library.data?.families.some((f) => f.family === family.family))
      .map((family) => ({ family: family.family, faces: family.faces, source: family.source })),
    ...(library.data?.families ?? []).map((family) => ({
      family: family.family,
      faces: libraryFaces(family.styles),
      source: 'google' as const,
    })),
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" onCloseAutoFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Fonts</DialogTitle>
          <DialogDescription>
            Tick a font to add it to My fonts. Fonts are copied into the workspace, so documents
            never depend on Google.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[1fr_12rem] gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <Input
              aria-label="Search fonts"
              placeholder="Search fonts"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
            <div className="grid grid-cols-3 gap-2">
              <NativeSelect
                aria-label="Category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="Script"
                value={script}
                onChange={(event) => setScript(event.target.value)}
              >
                <option value="">All scripts</option>
                {SCRIPTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="Sort"
                value={sort}
                onChange={(event) => setSort(event.target.value as 'popularity' | 'alpha')}
              >
                <option value="popularity">Popular</option>
                <option value="alpha">A to Z</option>
              </NativeSelect>
            </div>
            {failure ? (
              <p role="status" className="text-sm text-fg-muted">
                {problem(failure)}
              </p>
            ) : null}
            <ul className="h-72 overflow-auto rounded-md border" aria-label="Fonts found">
              {rows.map((row) => {
                const id = `font-${row.family.replace(/\W+/g, '-')}`;
                return (
                  <li
                    key={row.family}
                    className="flex items-center gap-3 border-b px-3 py-2 last:border-0"
                  >
                    <Checkbox
                      id={id}
                      checked={mine.has(row.family)}
                      disabled={add.isPending || remove.isPending}
                      onCheckedChange={(checked) =>
                        checked ? add.mutate(row.family) : remove.mutate(row.family)
                      }
                    />
                    <label htmlFor={id} className="flex-1 truncate">
                      {row.family}
                    </label>
                    <span className="text-sm text-fg-muted">{styleSummary(row.faces)}</span>
                  </li>
                );
              })}
              {rows.length === 0 && !library.isLoading && (
                <li className="px-3 py-6 text-center text-sm text-fg-muted">No fonts found.</li>
              )}
            </ul>
          </div>
          <section aria-label="My fonts" className="flex min-w-0 flex-col gap-2">
            <h3 className="font-medium">My fonts</h3>
            <ul className="flex flex-col gap-1">
              {workspace.map((family) => (
                <li key={family.family} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 truncate">{family.family}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${family.family}`}
                    onClick={() => remove.mutate(family.family)}
                  >
                    Remove
                  </Button>
                </li>
              ))}
              {workspace.length === 0 && (
                <li className="text-sm text-fg-muted">Only the built-in fonts so far.</li>
              )}
            </ul>
          </section>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>OK</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
    <fieldset className="m-0 flex items-center border-0 p-0" aria-label="Font size">
      <Tool
        label="Decrease font size"
        disabled={disabled || (size ?? MIN_SIZE + 1) <= MIN_SIZE}
        onPress={() => apply(stepSize(size ?? 11, -1))}
      >
        <Minus />
      </Tool>
      <Input
        aria-label="Size"
        inputMode="decimal"
        className="h-7 w-11 px-1 text-center"
        disabled={disabled}
        value={shown}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKey}
        onBlur={() => setDraft(null)}
      />
      <Tool
        label="Increase font size"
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
          className="flex-col gap-0"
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

function NumberedList({ pressed, disabled }: { pressed: boolean; disabled: boolean }) {
  return (
    <div className="flex items-center">
      <Tool
        label="Numbered list"
        pressed={pressed}
        onPress={() => applyList('number')}
        disabled={disabled}
      >
        <ListOrdered />
      </Tool>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild disabled={disabled || !pressed}>
          <Button variant="ghost" size="icon" className="w-4" aria-label="Numbering options">
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent onCloseAutoFocus={returnFocus}>
          <DropdownMenuItem onSelect={() => restartNumbering(1)}>
            Restart numbering
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => restartNumbering(null)}>
            Continue previous list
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
          aria-label="Line and paragraph spacing"
          title="Line and paragraph spacing"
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
              {value === 1 ? 'Single' : value === 2 ? 'Double' : value}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setParagraph({ spaceBefore: before ? null : 12 })}>
          {before ? 'Remove space before paragraph' : 'Add space before paragraph'}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setParagraph({ spaceAfter: after ? null : 12 })}>
          {after ? 'Remove space after paragraph' : 'Add space after paragraph'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ALIGNS = [
  { value: 'start', label: 'Align left', icon: AlignLeft },
  { value: 'center', label: 'Centre', icon: AlignCenter },
  { value: 'end', label: 'Align right', icon: AlignRight },
  { value: 'justify', label: 'Justify', icon: AlignJustify },
] as const;

export function FormatBar({ workspaceId }: { workspaceId: string }) {
  const template = useFormatState();
  const fontProblem = useEditor((state) => state.fontProblem);
  if (!template) return null;
  const { text, selection } = useEditor.getState();
  const disabled = !text && !selection;
  const marks = currentMarks(template);
  const paragraph = currentParagraph(template);
  const align = (paragraph.align as string | undefined) ?? 'start';
  const list = currentList(template);
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      onKeyDown={toolbarKey}
      className="flex flex-wrap items-center gap-0.5 border-b bg-surface px-3 py-1"
    >
      <StyleMenu template={template} disabled={disabled} />
      <Divider />
      <FontMenu template={template} workspaceId={workspaceId} disabled={disabled} />
      <Divider />
      <SizeControl template={template} disabled={disabled} />
      <Divider />
      <Tool
        label="Bold"
        pressed={marks.bold === true}
        onPress={() => toggle('bold')}
        disabled={disabled}
      >
        <Bold />
      </Tool>
      <Tool
        label="Italic"
        pressed={marks.italic === true}
        onPress={() => toggle('italic')}
        disabled={disabled}
      >
        <Italic />
      </Tool>
      <Tool
        label="Underline"
        pressed={marks.underline === true}
        onPress={() => toggle('underline')}
        disabled={disabled}
      >
        <Underline />
      </Tool>
      <Tool
        label="Strikethrough"
        pressed={marks.strike === true}
        onPress={() => toggle('strike')}
        disabled={disabled}
      >
        <Strikethrough />
      </Tool>
      <Tool
        label="Superscript"
        pressed={marks.script === 'super'}
        onPress={() => toggleScript('super')}
        disabled={disabled}
      >
        <Superscript />
      </Tool>
      <Tool
        label="Subscript"
        pressed={marks.script === 'sub'}
        onPress={() => toggleScript('sub')}
        disabled={disabled}
      >
        <Subscript />
      </Tool>
      <ColourMenu
        label="Text colour"
        mark="color"
        value={marks.color}
        none="Automatic"
        disabled={disabled}
      >
        <Baseline />
      </ColourMenu>
      <ColourMenu
        label="Highlight colour"
        mark="highlight"
        value={marks.highlight}
        none="None"
        disabled={disabled}
      >
        <Highlighter />
      </ColourMenu>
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
      <Divider />
      <Tool
        label="Bulleted list"
        pressed={list?.kind === 'bullet'}
        onPress={() => applyList('bullet')}
        disabled={disabled}
      >
        <List />
      </Tool>
      <NumberedList pressed={list?.kind === 'number'} disabled={disabled} />
      <Tool
        label="Checklist"
        pressed={list?.kind === 'check'}
        onPress={() => applyList('check')}
        disabled={disabled}
      >
        <ListChecks />
      </Tool>
      <Tool label="Decrease indent" onPress={() => indent(-1)} disabled={disabled || !list}>
        <IndentDecrease />
      </Tool>
      <Tool label="Increase indent" onPress={() => indent(1)} disabled={disabled || !list}>
        <IndentIncrease />
      </Tool>
      <Divider />
      <Tool label="Insert link" onPress={openLinkEditor} disabled={!text}>
        <Link2 />
      </Tool>
      <TableMenu disabled={!text} />
      <InsertPicture workspaceId={workspaceId} disabled={!text} />
      <Divider />
      <Tool label="Clear formatting" onPress={clearMarks} disabled={disabled}>
        <RemoveFormatting />
      </Tool>
      {fontProblem.length > 0 && (
        <span role="status" className="ml-2 text-sm text-fg-muted">
          Could not load {fontProblem.join(', ')}; shown in the default font.
        </span>
      )}
    </div>
  );
}
