// The right panel (docs/design/editor.md, "Panels and tools"): Properties of the selection, and page setup.
import {
  type Block,
  moveBlock,
  removeBlock,
  type TemplateDocument,
  updateBlock,
  walkTemplate,
} from '@pageloom/core';
import {
  Button,
  Label,
  NativeSelect,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@pageloom/ui';
import {
  FileCog,
  type LucideIcon,
  MessagesSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { lazy, type ReactNode, Suspense, useId, useMemo } from 'react';
import type { PageInfo } from '../engine/protocol';
import { isRtl, t } from '../i18n';
import { ChartProperties } from './chart-props';
import { CheckCount, CheckPanel } from './check-panel';
import { CodeProperties } from './code-props';
import { detachOne, enterComponent } from './components';
import { ArrangeSection, ItemSettings } from './design-tools';
import { useEmbedding } from './embedding';
import { FieldProperties } from './field-props';
import { PictureProperties } from './images';
import { PageSetupPanel, UnitField } from './page-setup';
import { type RightTab, useEditor } from './store';
import { BoundTableProperties, RowsFromData } from './table-data';
import { TableProperties } from './table-props';
import { cellAt, tableOf } from './tables';
import { buildTree, typeLabel } from './tree';

// Loaded when the tab first opens (adr/0171).
const AssistantPanel = lazy(() => import('./assistant-panel'));
const CommentsPanel = lazy(() => import('./comments-panel'));

type Frame = { x: number; y: number; w: number; h: number; rotation?: number };

function findBlock(template: TemplateDocument, id: string): Block | undefined {
  let found: Block | undefined;
  walkTemplate(template, (node) => {
    if (!found && node.kind === 'Block' && node.value.id === id) found = node.value;
  });
  return found;
}

function canvasFrame(template: TemplateDocument, canvas: string, index: number): Frame | undefined {
  const block = findBlock(template, canvas) as { children?: { frame: Frame }[] } | undefined;
  return block?.children?.[index]?.frame;
}

export function removeSelected() {
  const { selection, also, run, select } = useEditor.getState();
  if (!selection) return;
  const ids = [selection, ...also];
  if (run((t) => ids.reduce((next, id) => removeBlock(next, { id }), t))) select(null);
}

function Properties({ pages }: { pages: PageInfo[] }) {
  const template = useEditor((state) => state.template);
  const selection = useEditor((state) => state.selection);
  const unit = useEditor((state) => state.unit);
  const run = useEditor((state) => state.run);
  const levelId = useId();
  const tree = useMemo(() => (template ? buildTree(template) : null), [template]);
  if (!template || !tree) return null;
  if (!selection) {
    return (
      <p className="p-3 text-sm text-fg-muted">
        {t(
          'ed.rightPanel.selectABlockOn',
          'Select a block on the page or in the outline to see its properties.',
        )}
      </p>
    );
  }
  const block = findBlock(template, selection);
  const place = tree.places.get(selection);
  if (!block || !place) return null;
  const cellTable = cellAt(template, selection)?.table;
  const table = block.t === 'table' ? block : cellTable ? tableOf(template, cellTable) : undefined;
  const frame =
    place.canvas !== undefined && place.index !== undefined
      ? canvasFrame(template, place.canvas, place.index)
      : undefined;
  const setFrame = (change: Partial<Frame>) => {
    if (!frame || place.canvas === undefined || place.index === undefined) return;
    const canvas = place.canvas;
    const index = place.index;
    run((t) =>
      moveBlock(t, {
        id: selection,
        to: { parent: { block: canvas }, index },
        frame: { rotation: 0, ...frame, ...change } as never,
      }),
    );
  };

  return (
    <section className="grid gap-4 p-3" aria-label={t('ed.rightPanel.properties', 'Properties')}>
      <div>
        <h2 className="font-medium">{typeLabel(block.t)}</h2>
        <p className="font-mono text-xs text-fg-muted">{block.id}</p>
      </div>
      {block.t === 'heading' && (
        <div className="grid gap-1">
          <Label htmlFor={levelId}>{t('ed.rightPanel.level', 'Level')}</Label>
          <NativeSelect
            id={levelId}
            value={String((block as { level?: number }).level ?? 1)}
            onChange={(event) =>
              run((t) =>
                updateBlock(t, { id: selection, set: { level: Number(event.target.value) } }),
              )
            }
          >
            {[1, 2, 3, 4, 5, 6].map((level) => (
              <option key={level} value={level}>
                {t('ed.rightPanel.heading', 'Heading {level}', { level })}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={`${levelId}-layer`}>{t('ed.rightPanel.show', 'Show')}</Label>
        <NativeSelect
          id={`${levelId}-layer`}
          value={(block as { layer?: string }).layer ?? 'always'}
          onChange={(event) => {
            const layer = event.target.value;
            run((t) =>
              layer === 'always'
                ? updateBlock(t, { id: selection, unset: ['layer'] })
                : updateBlock(t, { id: selection, set: { layer } }),
            );
          }}
        >
          <option value="always">{t('ed.rightPanel.showAlways', 'Always')}</option>
          <option value="print">{t('ed.rightPanel.showPrint', 'Only when printed')}</option>
          <option value="screen">{t('ed.rightPanel.showScreen', 'Only on screen')}</option>
        </NativeSelect>
      </div>
      {block.t === 'image' && <PictureProperties block={block} inFlow={!frame} />}
      {(block.t === 'formField' || block.t === 'signature') && <FieldProperties block={block} />}
      {block.t === 'chart' && <ChartProperties block={block} />}
      {block.t === 'code' && <CodeProperties block={block} />}
      {block.t === 'formula' && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => useEditor.getState().editFormula(block.id)}
        >
          {t('ed.rightPanel.editFormula', 'Edit formula')}
        </Button>
      )}
      {block.t === 'component' && (
        <div className="grid gap-2" data-testid="instance-properties">
          <p className="text-sm">
            {t('ed.rightPanel.showsTheComponent', 'Shows the component')}{' '}
            <strong>{(block as { ref: string }).ref}</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => enterComponent((block as { ref: string }).ref)}
            >
              {t('ed.rightPanel.editComponent', 'Edit component')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => detachOne(block.id)}>
              {t('ed.rightPanel.detach', 'Detach')}
            </Button>
          </div>
          <p className="text-xs text-fg-muted">
            {t(
              'ed.rightPanel.detachPutsACopy',
              'Detach puts a copy here that no longer follows the component.',
            )}
          </p>
        </div>
      )}
      {table && table.binding === undefined && (
        <>
          <TableProperties selection={selection} />
          <RowsFromData table={table.id} />
        </>
      )}
      {table && table.binding !== undefined && <BoundTableProperties block={table} />}
      {frame && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">
            {t('ed.rightPanel.positionAndSize', 'Position and size')}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            <UnitField label="X" points={frame.x} unit={unit} onCommit={(x) => setFrame({ x })} />
            <UnitField label="Y" points={frame.y} unit={unit} onCommit={(y) => setFrame({ y })} />
            <UnitField
              label={t('ed.rightPanel.width', 'Width')}
              points={frame.w}
              unit={unit}
              onCommit={(w) => setFrame({ w })}
            />
            <UnitField
              label={t('ed.rightPanel.height', 'Height')}
              points={frame.h}
              unit={unit}
              onCommit={(h) => setFrame({ h })}
            />
          </div>
        </fieldset>
      )}
      {frame && <ItemSettings id={selection} />}
      {frame && <ArrangeSection pages={pages} />}
      <Button variant="outline" onClick={removeSelected} className="w-fit">
        <Trash2 aria-hidden /> {t('ed.rightPanel.deleteBlock', 'Delete block')}
      </Button>
    </section>
  );
}

/** A tab as its icon; the one on show has its name beside it, so all five fit the panel. */
function Tab({
  value,
  on,
  icon: Icon,
  more,
  children,
}: {
  value: RightTab;
  on: RightTab;
  icon: LucideIcon;
  more?: ReactNode;
  children: string;
}) {
  return (
    <TabsTrigger
      value={value}
      title={children}
      className="h-7 gap-1.5 rounded-full px-2.5 transition-colors duration-(--pl-duration-fast) hover:text-fg data-[state=active]:text-primary"
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className={value === on ? undefined : 'sr-only'}>{children}</span>
      {more}
    </TabsTrigger>
  );
}

export function RightPanel({
  pageSize,
  pages,
  workspaceId,
  templateId,
}: {
  pageSize: { width: number; height: number } | null;
  pages: PageInfo[];
  workspaceId: string;
  templateId: string;
}) {
  const tab = useEditor((state) => state.rightTab);
  const setTab = useEditor((state) => state.setRightTab);
  // Embedded (adr/0194), the token opens the template, its fonts, pictures and check only.
  const embedded = useEmbedding() !== null;
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as RightTab)}
      dir={isRtl() ? 'rtl' : 'ltr'}
      className="flex min-h-0 flex-col border-s bg-panel"
      data-region="Right panel"
      aria-label={t('ed.rightPanel.rightPanel', 'Right panel')}
    >
      <TabsList className="m-2 h-9 justify-between rounded-full">
        <Tab value="properties" on={tab} icon={SlidersHorizontal}>
          {t('ed.rightPanel.properties', 'Properties')}
        </Tab>
        <Tab value="page" on={tab} icon={FileCog}>
          {t('ed.rightPanel.page', 'Page')}
        </Tab>
        <Tab value="check" on={tab} icon={ShieldCheck} more={<CheckCount />}>
          {t('ed.rightPanel.check', 'Check')}
        </Tab>
        {!embedded && (
          <>
            <Tab value="assistant" on={tab} icon={Sparkles}>
              {t('ed.rightPanel.assistant', 'Assistant')}
            </Tab>
            <Tab value="comments" on={tab} icon={MessagesSquare}>
              {t('ed.rightPanel.review', 'Review')}
            </Tab>
          </>
        )}
      </TabsList>
      <div className="min-h-0 flex-1 overflow-auto">
        <TabsContent value="properties" className="pt-0">
          <Properties pages={pages} />
        </TabsContent>
        <TabsContent value="page" className="pt-0">
          <PageSetupPanel pageSize={pageSize} />
        </TabsContent>
        <TabsContent value="check" className="pt-0">
          <CheckPanel workspaceId={workspaceId} />
        </TabsContent>
        <TabsContent value="assistant" className="pt-0">
          <Suspense
            fallback={
              <p className="p-3 text-sm text-fg-muted">
                {t('ed.rightPanel.openingTheAssistant', 'Opening the assistant…')}
              </p>
            }
          >
            <AssistantPanel workspaceId={workspaceId} templateId={templateId} />
          </Suspense>
        </TabsContent>
        <TabsContent value="comments" className="pt-0">
          <Suspense
            fallback={
              <p className="p-3 text-sm text-fg-muted">
                {t('ed.comments.loading', 'Loading comments…')}
              </p>
            }
          >
            <CommentsPanel workspaceId={workspaceId} templateId={templateId} />
          </Suspense>
        </TabsContent>
      </div>
    </Tabs>
  );
}
