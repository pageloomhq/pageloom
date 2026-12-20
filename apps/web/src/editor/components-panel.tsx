// The Components tab (build item 4.12b, adr/0163): the template's components with how often each is
// used; make one from the selection, add an instance, edit, rename, and delete one nothing uses.
import { MOST_COMPONENT_NAME } from '@pageloom/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
} from '@pageloom/ui';
import { MoreHorizontal } from 'lucide-react';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  componentList,
  deleteOne,
  enterComponent,
  freeName,
  insertInstance,
  leaveComponent,
  makeComponent,
  renameOne,
  selectedForComponent,
  useComponentEdit,
} from './components';
import { useEditor } from './store';

function NameForm({
  initial,
  label,
  submit,
  onDone,
}: {
  initial: string;
  label: string;
  submit: string;
  onDone(name: string | null): boolean;
}) {
  const [name, setName] = useState(initial);
  const id = useId();
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onDone(name.trim());
  };
  return (
    <form className="grid gap-1.5" onSubmit={send}>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={name}
          maxLength={MOST_COMPONENT_NAME}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onDone(null);
            }
          }}
        />
        <Button type="submit" size="sm">
          {submit}
        </Button>
      </div>
    </form>
  );
}

export function ComponentsPanel() {
  const template = useEditor((state) => state.template);
  const selection = useEditor((state) => state.selection);
  const also = useEditor((state) => state.also);
  const problem = useEditor((state) => state.problem);
  const editing = useComponentEdit((state) => state.editing);
  const [making, setMaking] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection decides what can be made.
  const selected = useMemo(() => selectedForComponent(), [template, selection, also]);
  const list = useMemo(() => (template ? componentList(template) : []), [template]);
  if (!template) return null;
  return (
    <div className="grid gap-3 p-3">
      <p className="text-sm text-fg-muted">
        {t(
          'ed.componentsPanel.aComponentIsKept',
          'A component is kept once and shown wherever you add it. Change it, and every place follows.',
        )}
      </p>
      {making ? (
        <NameForm
          initial={freeName(template)}
          label={t('ed.componentsPanel.nameOfTheNew', 'Name of the new component')}
          submit="Make"
          onDone={(name) => {
            if (name === null || makeComponent(name)) setMaking(false);
            return true;
          }}
        />
      ) : (
        <Button
          variant="secondary"
          disabled={selected.length === 0}
          title={
            selected.length === 0
              ? t('ed.componentsPanel.selectABlockIn', 'Select a block in the flow first.')
              : undefined
          }
          onClick={() => setMaking(true)}
        >
          {t('ed.componentsPanel.makeComponent', 'Make component')}
        </Button>
      )}
      {problem && (making || renaming) ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
      {list.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('ed.componentsPanel.noComponentsYet', 'No components yet.')}
        </p>
      ) : (
        <ul className="grid gap-1" aria-label={t('ed.componentsPanel.components', 'Components')}>
          {list.map(({ name, uses }) => (
            <li key={name} className="grid gap-1 rounded-md border p-2" data-component={name}>
              {renaming === name ? (
                <NameForm
                  initial={name}
                  label={t('ed.componentsPanel.newNameFor', 'New name for {name}', { name })}
                  submit="Rename"
                  onDone={(next) => {
                    if (next === null || renameOne(name, next)) setRenaming(null);
                    return true;
                  }}
                />
              ) : (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="text-xs text-fg-muted">
                      {uses === 0
                        ? t('ed.componentsPanel.notUsed', 'Not used')
                        : uses === 1
                          ? t('ed.componentsPanel.usedOnce', 'Used once')
                          : t('ed.componentsPanel.usedTimes', 'Used {uses} times', { uses })}
                      {editing === name ? t('ed.componentsPanel.editingSuffix', ' · editing') : ''}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={t('ed.componentsPanel.add2', 'Add {name}', { name })}
                    disabled={editing === name}
                    onClick={() => insertInstance(name)}
                  >
                    {t('ed.componentsPanel.add', 'Add')}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t('ed.componentsPanel.moreFor', 'More for {name}', { name })}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => enterComponent(name)}>
                        {t('ed.componentsPanel.edit', 'Edit')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setRenaming(name)}>
                        {t('ed.componentsPanel.rename', 'Rename')}
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={uses > 0} onSelect={() => deleteOne(name)}>
                        {uses > 0
                          ? t(
                              'ed.componentsPanel.deleteDetachOrRemove',
                              'Delete (detach or remove its uses first)',
                            )
                          : t('ed.componentsPanel.delete', 'Delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Over the pages while a component is edited: what is edited, and the way back. */
export function ComponentBar() {
  const editing = useComponentEdit((state) => state.editing);
  if (!editing) return null;
  return (
    <section
      aria-label={t('ed.componentsPanel.componentEditing', 'Component editing')}
      data-testid="component-bar"
      className="sticky top-0 z-20 flex items-center gap-3 border-b bg-surface px-4 py-2 text-sm shadow-sm"
    >
      <p className="min-w-0 flex-1">
        {t('ed.componentsPanel.editingTheComponent', 'Editing the component')}{' '}
        <strong>{editing}</strong>
        {t('ed.componentsPanel.everyPlaceThatShows', '. Every place that shows it changes too.')}
      </p>
      <Button size="sm" onClick={leaveComponent}>
        {t('ed.componentsPanel.done', 'Done')}
      </Button>
    </section>
  );
}
