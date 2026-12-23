// The left panel (docs/design/editor.md, "Panels and tools"): Add, Outline, Data and Assets.
import {
  type Block,
  deleteText,
  insertBlock,
  insertField,
  type Position,
  type TemplateDocument,
  walkTemplate,
} from '@pageloom/core';
import { Button, cn, Tabs, TabsContent, TabsList, TabsTrigger } from '@pageloom/ui';
import {
  AlignLeft,
  ArrowLeft,
  Barcode,
  ChartColumn,
  ChevronDown,
  CodeXml,
  Component,
  Database,
  Heading,
  Image,
  Images,
  Languages,
  LayoutGrid,
  List,
  ListTree,
  type LucideIcon,
  MapPin,
  Minus,
  PanelBottom,
  PanelTop,
  PenLine,
  QrCode,
  Rows3,
  SeparatorHorizontal,
  Shapes,
  Sigma,
  Table,
  TableOfContents,
  TextCursorInput,
} from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { isRtl, t } from '../i18n';
import { focusText } from './a11y';
import { BLOCK_KINDS, type BlockKind, FLOW_ONLY, newId } from './catalog';
import { withCodeFont } from './code-font';
import { useComponentEdit } from './components';
import { ComponentsPanel } from './components-panel';
import { modelText } from './find';
import { pageMarginsOf } from './page-setup';
import { fieldPaths } from './popups';
import { enterRunningHere } from './running';
import { type LeftTab, useEditor } from './store';

// The Data tab's editors are their own chunk: they are large and most visits never open them.
const DataEditors = lazy(() => import('./data-panel'));
// The Languages tab is its own chunk (adr/0173).
const LanguagesPanel = lazy(() =>
  import('./languages-panel').then((module) => ({ default: module.LanguagesPanel })),
);

import { buildTree, type OutlineNode, sectionCanvas, type Tree } from './tree';
import { ordered } from './typing';

/** Its own chunk: only the Assets tab needs it, and it keeps the editor chunk inside its budget. */
const AssetsPanel = lazy(() =>
  import('./assets-panel').then((module) => ({ default: module.AssetsPanel })),
);

/** Where a new block goes in document mode: after the selected block, else at the end of the section. */
function flowPosition(
  template: TemplateDocument,
  tree: Tree,
  selection: string | null,
  section: number,
): Position {
  const place = selection ? tree.places.get(selection) : undefined;
  const editing = useComponentEdit.getState().editing;
  if (selection && place && !place.canvas && place.area === (editing ? 'component' : 'body'))
    return { after: selection };
  // While a component is edited, new blocks go into it.
  if (editing) return { parent: { component: editing } };
  return { parent: { section: template.sections[section]?.id as string } };
}

/** Inserts a block; a code block brings the mono font with it, in the same step (adr/0230). */
function withCode(
  template: TemplateDocument,
  block: Block,
  insert: (template: TemplateDocument, block: Block) => TemplateDocument,
): TemplateDocument {
  const prepared = withCodeFont(template, block);
  return insert(prepared.template, prepared.block);
}

export function addBlock(kind: BlockKind) {
  const { template } = useEditor.getState();
  if (!template || !kind.create) return;
  placeBlock(kind.create(newId(template)), kind.size, FLOW_ONLY.has(kind.id));
}

/**
 * Puts a new block where the editor is: in design mode on the selected (or the section's) canvas at
 * `size`, else after the selected block or at the end of the section. Selects it; false if it could
 * not be placed.
 */
export function placeBlock(block: Block, size: { w: number; h: number }, flowOnly = false) {
  const { template, mode, selection, section, run, select } = useEditor.getState();
  if (!template) return false;
  const tree = buildTree(template);
  const sectionIndex = Math.max(
    0,
    template.sections.findIndex((s) => s.id === section),
  );
  const id = block.id;
  if (mode === 'design' && !flowOnly && !useComponentEdit.getState().editing) {
    const place = selection ? tree.places.get(selection) : undefined;
    const canvas = place?.canvas ?? sectionCanvas(template, place?.section ?? sectionIndex);
    if (!canvas) {
      useEditor.setState({
        problem: t(
          'ed.leftPanel.thisSectionHasNo',
          'This section has no design canvas yet. Add one first.',
        ),
      });
      return false;
    }
    const items =
      (
        template.sections.flatMap((s) => s.body).find((b) => b.id === canvas) as
          | { children: unknown[] }
          | undefined
      )?.children.length ?? 0;
    const margins = pageMarginsOf(template, place?.section ?? sectionIndex);
    const step = (items % 10) * 12;
    const ok = run((t) =>
      withCode(t, block, (next, placed) =>
        insertBlock(next, {
          block: placed,
          at: { parent: { block: canvas } },
          frame: {
            x: margins.left + step,
            y: margins.top + step,
            w: size.w,
            h: size.h,
            rotation: 0,
          },
        }),
      ),
    );
    if (ok) select(id);
    return ok;
  }
  const ok = run((t) =>
    withCode(t, block, (next, placed) =>
      insertBlock(next, { block: placed, at: flowPosition(next, tree, selection, sectionIndex) }),
    ),
  );
  if (ok) select(id);
  return ok;
}

function addCanvas() {
  const { template, section, run, select } = useEditor.getState();
  if (!template) return;
  const id = newId(template);
  const sectionId = section ?? template.sections[0]?.id;
  if (!sectionId) return;
  if (
    run((t) =>
      insertBlock(t, {
        block: { id, t: 'canvas', height: 'page', children: [] } as never,
        at: { parent: { section: sectionId } },
      }),
    )
  ) {
    select(id);
  }
}

const KIND_ICONS: Record<string, LucideIcon> = {
  paragraph: AlignLeft,
  heading: Heading,
  list: List,
  table: Table,
  formula: Sigma,
  qr: QrCode,
  barcode: Barcode,
  shape: Shapes,
  keyValue: Rows3,
  horizontalRule: Minus,
  pageBreak: SeparatorHorizontal,
  toc: TableOfContents,
  image: Image,
  chart: ChartColumn,
  formField: TextCursorInput,
  signature: PenLine,
  code: CodeXml,
  address: MapPin,
  component: Component,
};

/** A card of the Add tab: the block's picture over its name. */
const ADD_CARD =
  'h-auto w-full flex-col gap-1.5 whitespace-normal rounded-lg border-transparent bg-surface-muted/70 px-1 py-3 text-center text-xs leading-tight hover:border-primary/40 hover:bg-primary/5 hover:text-primary [&_svg]:size-5 [&_svg]:text-fg-muted hover:[&_svg]:text-primary';

function AddPanel() {
  const mode = useEditor((state) => state.mode);
  // Only the answer is followed, not the template: the panel stays as it is while people type.
  const needsCanvas = useEditor(({ mode, template, section }) => {
    if (mode !== 'design' || !template) return false;
    const index = template.sections.findIndex((s) => s.id === section);
    return !sectionCanvas(template, Math.max(0, index));
  });
  return (
    <div className="grid gap-3 px-3 pb-4">
      <p className="text-xs text-fg-muted">
        {mode === 'design'
          ? t(
              'ed.leftPanel.blocksArePlacedOn',
              'Blocks are placed on the design canvas, where you can position them freely.',
            )
          : t(
              'ed.leftPanel.blocksGoAfterThe',
              'Blocks go after the selected block, or at the end of the section.',
            )}
      </p>
      {mode === 'document' && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className={ADD_CARD} onClick={() => enterRunningHere('header')}>
            <PanelTop aria-hidden />
            {t('ed.leftPanel.header', 'Header')}
          </Button>
          <Button variant="outline" className={ADD_CARD} onClick={() => enterRunningHere('footer')}>
            <PanelBottom aria-hidden />
            {t('ed.leftPanel.footer', 'Footer')}
          </Button>
        </div>
      )}
      {needsCanvas && (
        <Button variant="secondary" onClick={addCanvas}>
          {t('ed.leftPanel.addADesignCanvas', 'Add a design canvas')}
        </Button>
      )}
      <ul
        className="grid grid-cols-2 gap-2"
        aria-label={t('ed.leftPanel.blocksToAdd', 'Blocks to add')}
      >
        {BLOCK_KINDS.filter((kind) => !(mode === 'design' && FLOW_ONLY.has(kind.id))).map(
          (kind) => {
            const Icon = KIND_ICONS[kind.id];
            return (
              <li key={kind.id}>
                <Button
                  variant="outline"
                  className={ADD_CARD}
                  disabled={!kind.create && !kind.picker}
                  title={kind.later}
                  aria-label={
                    kind.later
                      ? t('ed.leftPanel.text', '{label}: {later}', {
                          label: kind.label,
                          later: kind.later,
                        })
                      : t('ed.leftPanel.addKind', 'Add {kind}', { kind: kind.label })
                  }
                  onClick={() =>
                    kind.picker ? useEditor.getState().setLeftTab(kind.picker) : addBlock(kind)
                  }
                >
                  {Icon && <Icon aria-hidden />}
                  {kind.label}
                </Button>
              </li>
            );
          },
        )}
      </ul>
    </div>
  );
}

const ROW =
  'w-full truncate rounded-sm px-2 py-1.5 text-start text-sm transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted';

function OutlineItems({ nodes, depth }: { nodes: OutlineNode[]; depth: number }) {
  const selection = useEditor((state) => state.selection);
  const select = useEditor((state) => state.select);
  return (
    <ul className="grid grid-cols-1">
      {nodes.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            className={cn(ROW, node.id === selection && 'bg-primary/10 font-medium text-primary')}
            style={{ paddingInlineStart: 8 + depth * 12 }}
            aria-current={node.id === selection ? 'true' : undefined}
            onClick={() => select(node.id)}
          >
            {node.label}
          </button>
          {node.children.length > 0 && <OutlineItems nodes={node.children} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  );
}

export interface HeadingEntry {
  id: string;
  level: number;
  text: string;
  section: string;
}

/** The headings in the sections' bodies, in reading order (headers and footers are left out). */
export function headingsOf(template: TemplateDocument): HeadingEntry[] {
  const found: HeadingEntry[] = [];
  walkTemplate(template, (node, _path, scope, trail) => {
    if (node.kind !== 'Block' || node.value.t !== 'heading' || scope.component) return;
    if (trail[0] !== 'sections' || trail[2] !== 'body') return;
    const block = node.value as {
      id: string;
      level: number;
      runs: Parameters<typeof modelText>[0];
    };
    const text = modelText(block.runs).replaceAll('\uFFFC', '').trim();
    const section = template.sections[trail[1] as number]?.id as string;
    found.push({
      id: block.id,
      level: block.level,
      text: text || t('ed.leftPanel.untitledHeading', 'Untitled heading'),
      section,
    });
  });
  return found;
}

/** Puts the caret at the start of a heading and brings it into view. */
function goToHeading(entry: HeadingEntry) {
  const { setSection, setText } = useEditor.getState();
  setSection(entry.section);
  setText({ anchor: { block: entry.id, offset: 0 }, focus: { block: entry.id, offset: 0 } });
  focusText();
}

/** The document's own contents: chapters that fold, with the one the caret is in marked. */
function HeadingsOutline({ template }: { template: TemplateDocument }) {
  const headings = useMemo(() => headingsOf(template), [template]);
  const at = useEditor((state) => state.text?.focus.block);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  if (headings.length === 0) return null;
  const top = Math.min(...headings.map((h) => h.level));
  const fold = (id: string) =>
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  let hidden = false;
  return (
    <section aria-label={t('ed.leftPanel.headings', 'Headings')} className="border-b pb-3">
      <ul className="grid grid-cols-1" data-testid="headings-outline">
        {headings.map((heading, index) => {
          const chapter = heading.level === top;
          if (chapter) hidden = folded.has(heading.id);
          else if (hidden) return null;
          const parts = chapter && (headings[index + 1]?.level ?? 0) > top;
          const open = !folded.has(heading.id);
          return (
            <li key={heading.id} className="flex items-center gap-1">
              <button
                type="button"
                className={cn(
                  ROW,
                  'flex min-w-0 items-center gap-2',
                  chapter && 'font-medium',
                  heading.id === at && 'font-medium text-primary',
                )}
                style={{ paddingInlineStart: 4 + (heading.level - top) * 18 }}
                aria-current={heading.id === at ? 'location' : undefined}
                aria-label={`${heading.text}, heading level ${heading.level}`}
                onClick={() => goToHeading(heading)}
              >
                <span className="h-px w-2.5 shrink-0 bg-current" aria-hidden />
                <span className="truncate">{heading.text}</span>
              </button>
              {parts && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-fg-muted"
                  aria-expanded={open}
                  aria-label={t('ed.leftPanel.partsOf', 'Parts of {heading}', {
                    heading: heading.text,
                  })}
                  onClick={() => fold(heading.id)}
                >
                  <ChevronDown
                    className={cn(
                      'transition-transform duration-(--pl-duration-fast)',
                      open && 'rotate-180',
                    )}
                  />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OutlinePanel() {
  const template = useEditor((state) => state.template);
  const setSection = useEditor((state) => state.setSection);
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  if (!tree || !template) return null;
  return (
    <nav
      aria-label={t('ed.leftPanel.outline', 'Outline')}
      className="grid grid-cols-1 gap-3 px-3 pb-4"
    >
      <HeadingsOutline template={template} />
      {tree.sections.map((section) => (
        <div key={section.id}>
          <button
            type="button"
            className="px-2 text-xs font-semibold uppercase tracking-wide text-fg-muted"
            onClick={() => setSection(section.id)}
          >
            {section.label}
          </button>
          {section.blocks.length === 0 ? (
            <p className="px-2 py-1 text-sm text-fg-muted">{t('ed.leftPanel.empty', 'Empty')}</p>
          ) : (
            <OutlineItems nodes={section.blocks} depth={0} />
          )}
        </div>
      ))}
    </nav>
  );
}

/** Puts a field at the caret, replacing any selected text in its block. */
function insertFieldAtCaret(path: string) {
  const { template, text, run, setText } = useEditor.getState();
  if (!template || !text) return;
  const [from, to] = ordered(text);
  const end = to.block === from.block ? to.offset : from.offset;
  const target = { block: from.block };
  if (
    run((t) =>
      insertField(deleteText(t, { target, from: from.offset, to: end }), {
        target,
        at: from.offset,
        path,
      }),
    )
  ) {
    const caret = { block: from.block, offset: from.offset + 1 };
    setText({ anchor: caret, focus: caret }, false, true);
  }
  document.querySelector<HTMLElement>('[data-editor-input]')?.focus({ preventScroll: true });
}

function DataPanel() {
  const template = useEditor((state) => state.template);
  const editing = useEditor((state) => state.text !== null);
  const paths = useMemo(() => (template ? fieldPaths(template) : []), [template]);
  return (
    <div className="grid gap-2 px-3 pb-4">
      <p className="text-sm text-fg-muted">
        {editing
          ? t(
              'ed.leftPanel.pickAFieldTo',
              'Pick a field to put it at the caret. You can also type two opening braces in the text.',
            )
          : t(
              'ed.leftPanel.clickInTheText',
              'Click in the text, then pick a field to put it there.',
            )}
      </p>
      <ul aria-label={t('ed.leftPanel.dataFields', 'Data fields')} className="grid gap-0.5">
        {paths.map((path) => (
          <li key={path}>
            <button
              type="button"
              className="w-full truncate rounded-sm px-2 py-1 text-start font-mono text-sm hover:bg-surface-muted disabled:opacity-50"
              disabled={!editing}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertFieldAtCaret(path)}
            >
              {path}
            </button>
          </li>
        ))}
        {paths.length === 0 && (
          <li className="text-sm text-fg-muted">
            {t('ed.leftPanel.noFieldsInThe', 'No fields in the sample data yet.')}
          </li>
        )}
      </ul>
      <div className="grid gap-4 border-t pt-3">
        <Suspense fallback={null}>
          <DataEditors />
        </Suspense>
      </div>
    </div>
  );
}

const tabs = (): { value: LeftTab; label: string; icon: LucideIcon }[] => [
  { value: 'add', label: t('ed.leftPanel.add', 'Add'), icon: LayoutGrid },
  { value: 'outline', label: t('ed.leftPanel.outline', 'Outline'), icon: ListTree },
  { value: 'data', label: t('ed.leftPanel.data', 'Data'), icon: Database },
  { value: 'assets', label: t('ed.leftPanel.assets', 'Assets'), icon: Images },
  { value: 'components', label: t('ed.leftPanel.components', 'Components'), icon: Component },
  { value: 'languages', label: t('ed.leftPanel.languages', 'Languages'), icon: Languages },
];

export function LeftPanel() {
  const tab = useEditor((state) => state.leftTab);
  const open = useEditor((state) => state.leftOpen);
  const { setLeftTab, setLeftOpen } = useEditor.getState();
  const all = tabs();
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setLeftTab(value as LeftTab)}
      orientation="vertical"
      dir={isRtl() ? 'rtl' : 'ltr'}
      className="flex min-h-0"
      data-region="Left panel"
      aria-label={t('ed.leftPanel.leftPanel', 'Left panel')}
    >
      <TabsList className="flex h-auto w-18 shrink-0 flex-col items-stretch justify-start gap-1 overflow-y-auto rounded-none bg-transparent p-1.5">
        {all.map(({ value, label, icon: Icon }) => (
          <TabsTrigger
            key={value}
            value={value}
            // The tab on show opens the panel again after it was closed.
            onClick={() => setLeftOpen(true)}
            className="h-auto flex-col gap-1 rounded-md px-0.5 py-2 text-[0.6875rem] leading-tight transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted hover:text-fg data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none"
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {open && (
        <div className="flex w-52 min-w-0 animate-fade flex-col overflow-hidden rounded-lg border bg-surface shadow-sm">
          <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
            <h2 className="truncate font-semibold">
              {all.find((item) => item.value === tab)?.label}
            </h2>
            <Button
              variant="outline"
              size="icon"
              className="size-7 rounded-full"
              aria-label={t('ed.leftPanel.hide', 'Hide the panel')}
              title={t('ed.leftPanel.hide', 'Hide the panel')}
              onClick={() => setLeftOpen(false)}
            >
              <ArrowLeft className="rtl:-scale-x-100" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <TabsContent value="add" className="pt-0">
              <AddPanel />
            </TabsContent>
            <TabsContent value="outline" className="pt-0">
              <OutlinePanel />
            </TabsContent>
            <TabsContent value="data" className="pt-0">
              <DataPanel />
            </TabsContent>
            <TabsContent value="assets" className="pt-0">
              <Suspense fallback={null}>
                <AssetsPanel />
              </Suspense>
            </TabsContent>
            <TabsContent value="components" className="pt-0">
              <ComponentsPanel />
            </TabsContent>
            <TabsContent value="languages" className="pt-0">
              <Suspense
                fallback={
                  <p className="p-3 text-sm text-fg-muted">
                    {t('ed.leftPanel.opening', 'Opening…')}
                  </p>
                }
              >
                <LanguagesPanel />
              </Suspense>
            </TabsContent>
          </div>
        </div>
      )}
    </Tabs>
  );
}
