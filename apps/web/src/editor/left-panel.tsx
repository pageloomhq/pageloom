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
import { lazy, Suspense, useMemo } from 'react';
import { t } from '../i18n';
import { focusText } from './a11y';
import { BLOCK_KINDS, type BlockKind, FLOW_ONLY, newId } from './catalog';
import { withCodeFont } from './code-font';
import { useComponentEdit } from './components';
import { ComponentsPanel } from './components-panel';
import { CalculationsEditor, SampleEditor, SchemaEditor } from './data-panel';
import { modelText } from './find';
import { pageMarginsOf } from './page-setup';
import { fieldPaths } from './popups';
import { enterRunningHere } from './running';
import { type LeftTab, useEditor } from './store';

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

function addBlock(kind: BlockKind) {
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

function AddPanel() {
  const mode = useEditor((state) => state.mode);
  // Only the answer is followed, not the template: the panel stays as it is while people type.
  const needsCanvas = useEditor(({ mode, template, section }) => {
    if (mode !== 'design' || !template) return false;
    const index = template.sections.findIndex((s) => s.id === section);
    return !sectionCanvas(template, Math.max(0, index));
  });
  return (
    <div className="grid gap-3 p-3">
      <p className="text-sm text-fg-muted">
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
          <Button variant="outline" onClick={() => enterRunningHere('header')}>
            {t('ed.leftPanel.header', 'Header')}
          </Button>
          <Button variant="outline" onClick={() => enterRunningHere('footer')}>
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
          (kind) => (
            <li key={kind.id}>
              <Button
                variant="outline"
                className="w-full justify-start"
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
                {kind.label}
              </Button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function OutlineItems({ nodes, depth }: { nodes: OutlineNode[]; depth: number }) {
  const selection = useEditor((state) => state.selection);
  const select = useEditor((state) => state.select);
  return (
    <ul className="grid">
      {nodes.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            className={cn(
              'w-full truncate rounded-sm px-2 py-1 text-left text-sm hover:bg-surface-muted',
              node.id === selection && 'bg-primary/10 font-medium text-fg',
            )}
            style={{ paddingLeft: 8 + depth * 12 }}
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

function HeadingsOutline({ template }: { template: TemplateDocument }) {
  const headings = useMemo(() => headingsOf(template), [template]);
  const at = useEditor((state) => state.text?.focus.block);
  if (headings.length === 0) return null;
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <section
      aria-label={t('ed.leftPanel.headings', 'Headings')}
      className="grid gap-1 border-b pb-2"
    >
      <h2 className="px-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">
        {t('ed.leftPanel.headings', 'Headings')}
      </h2>
      <ul className="grid" data-testid="headings-outline">
        {headings.map((heading) => (
          <li key={heading.id}>
            <button
              type="button"
              className={cn(
                'w-full truncate rounded-sm px-2 py-1 text-left text-sm hover:bg-surface-muted',
                heading.level === top && 'font-medium',
                heading.id === at && 'bg-primary/10',
              )}
              style={{ paddingLeft: 8 + (heading.level - top) * 12 }}
              aria-current={heading.id === at ? 'location' : undefined}
              aria-label={`${heading.text}, heading level ${heading.level}`}
              onClick={() => goToHeading(heading)}
            >
              {heading.text}
            </button>
          </li>
        ))}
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
    <nav aria-label={t('ed.leftPanel.outline', 'Outline')} className="grid gap-2 p-2">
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
    <div className="grid gap-2 p-3">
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
              className="w-full truncate rounded-sm px-2 py-1 text-left font-mono text-sm hover:bg-surface-muted disabled:opacity-50"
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
        <SampleEditor />
        <SchemaEditor />
        <CalculationsEditor />
      </div>
    </div>
  );
}

export function LeftPanel() {
  const tab = useEditor((state) => state.leftTab);
  const setTab = useEditor((state) => state.setLeftTab);
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as LeftTab)}
      className="flex min-h-0 flex-col border-e bg-surface"
      data-region="Left panel"
      aria-label={t('ed.leftPanel.leftPanel', 'Left panel')}
    >
      {/* Six tabs wrap onto a second line in the narrow panel. */}
      <TabsList className="m-2 h-auto flex-wrap justify-start">
        <TabsTrigger value="add">{t('ed.leftPanel.add', 'Add')}</TabsTrigger>
        <TabsTrigger value="outline">{t('ed.leftPanel.outline', 'Outline')}</TabsTrigger>
        <TabsTrigger value="data">{t('ed.leftPanel.data', 'Data')}</TabsTrigger>
        <TabsTrigger value="assets">{t('ed.leftPanel.assets', 'Assets')}</TabsTrigger>
        <TabsTrigger value="components">{t('ed.leftPanel.components', 'Components')}</TabsTrigger>
        <TabsTrigger value="languages">{t('ed.leftPanel.languages', 'Languages')}</TabsTrigger>
      </TabsList>
      <div className="min-h-0 flex-1 overflow-auto">
        <TabsContent value="add">
          <AddPanel />
        </TabsContent>
        <TabsContent value="outline">
          <OutlinePanel />
        </TabsContent>
        <TabsContent value="data">
          <DataPanel />
        </TabsContent>
        <TabsContent value="assets">
          <Suspense fallback={null}>
            <AssetsPanel />
          </Suspense>
        </TabsContent>
        <TabsContent value="components">
          <ComponentsPanel />
        </TabsContent>
        <TabsContent value="languages">
          <Suspense
            fallback={
              <p className="p-3 text-sm text-fg-muted">{t('ed.leftPanel.opening', 'Opening…')}</p>
            }
          >
            <LanguagesPanel />
          </Suspense>
        </TabsContent>
      </div>
    </Tabs>
  );
}
