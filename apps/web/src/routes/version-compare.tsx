// Compare two published versions (build item 5.10b, adr/0186): what changed block by block, and the
// pages as they print, each version under its own engine profile, side by side or with the
// differences marked. The newer version's sample data fills both.
import {
  compareTemplates,
  type JsonValue,
  type TemplateChange,
  type TemplateDocument,
} from '@pageloom/core';
import {
  Alert,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  NativeSelect,
} from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useFontFamilies } from '../editor/font-catalog';
import { typeLabel } from '../editor/tree';
import type { ComparedPage } from '../engine/protocol';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import { assets, templates } from '../lib/api';
import { Bitmap, close } from './publish-dialog';

/** Pages looked at; later pages are not drawn. */
const MOST_PAGES = 6;
const PAGE_SCALE = 0.5;

const isModel = (doc: unknown) => (doc as { kind?: unknown }).kind !== 'html';

function changeText(change: TemplateChange): string {
  if (change.kind === 'settings') {
    return t('compare.settings', 'Settings changed: {area}', { area: change.area });
  }
  const type = typeLabel(change.t);
  if (change.kind === 'added') return t('compare.added', 'Added {type}', { type });
  if (change.kind === 'removed') return t('compare.removed', 'Removed {type}', { type });
  if (change.kind === 'moved') return t('compare.moved', 'Moved {type}', { type });
  return t('compare.changed', 'Changed {type}', { type });
}

export interface VersionCompareProps {
  workspaceId: string;
  templateId: string;
  /** Version numbers, newest first. */
  versions: number[];
  open: boolean;
  onOpenChange(open: boolean): void;
}

export default function VersionCompare({
  workspaceId,
  templateId,
  versions,
  open,
  onOpenChange,
}: VersionCompareProps) {
  const [to, setTo] = useState(versions[0] ?? 1);
  const [from, setFrom] = useState(versions[1] ?? versions[0] ?? 1);
  const fromId = useId();
  const toId = useId();
  useFontFamilies(workspaceId);
  useEffect(() => {
    getEngine().setAssets(assets.base(workspaceId));
  }, [workspaceId]);
  const version = (number: number) => ({
    queryKey: ['templates', workspaceId, templateId, 'version', number],
    queryFn: () => templates.version(workspaceId, templateId, number),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const before = useQuery(version(from));
  const after = useQuery(version(to));
  const ready = before.data && after.data;
  const changes =
    ready && isModel(before.data.template) && isModel(after.data.template)
      ? compareTemplates(
          before.data.template as unknown as TemplateDocument,
          after.data.template as unknown as TemplateDocument,
        )
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('compare.title', 'Compare versions')}</DialogTitle>
          <DialogDescription>
            {t(
              'compare.description',
              'What changed between two published versions, and how their pages print with the newer version’s sample data.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-3">
          {(
            [
              [fromId, t('compare.from', 'From version'), from, setFrom],
              [toId, t('compare.to', 'To version'), to, setTo],
            ] as const
          ).map(([id, label, value, set]) => (
            <div key={id} className="grid gap-1">
              <Label htmlFor={id}>{label}</Label>
              <NativeSelect
                id={id}
                value={String(value)}
                onChange={(e) => set(Number(e.target.value))}
              >
                {versions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ))}
        </div>
        {!ready && <p className="text-sm text-fg-muted">{t('compare.loading', 'Loading…')}</p>}
        {ready && (
          <section className="grid gap-2" aria-label={t('compare.changes', 'Changes')}>
            <h3 className="font-medium">{t('compare.changes', 'Changes')}</h3>
            {changes === null ? (
              <p className="text-sm text-fg-muted">
                {t('compare.htmlTemplate', 'HTML templates are compared by their pages only.')}
              </p>
            ) : changes.length === 0 ? (
              <p className="text-sm text-fg-muted">
                {t('compare.noChanges', 'The two versions have the same content.')}
              </p>
            ) : (
              <ul className="grid gap-1 text-sm" data-testid="version-changes">
                {changes.map((change, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed for these two versions.
                  <li key={index} className="grid gap-0.5">
                    <span className="font-medium">{changeText(change)}</span>
                    {'before' in change && change.before && (
                      <del className="break-words text-danger">{change.before}</del>
                    )}
                    {'after' in change && change.after && (
                      <ins className="break-words text-success no-underline">{change.after}</ins>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {ready && from !== to && (
          <Pages
            key={`${from}-${to}`}
            before={{ template: before.data.template, profile: before.data.profile }}
            after={{ template: after.data.template, profile: after.data.profile }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Pages({
  before,
  after,
}: {
  before: { template: unknown; profile: string };
  after: { template: unknown; profile: string };
}) {
  const [drawn, setDrawn] = useState<ComparedPage[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [view, setView] = useState<'side' | 'diff'>('side');
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn once per pair (the key remounts)
  useEffect(() => {
    let live = true;
    let result: ComparedPage[] = [];
    const data = ((after.template as { sampleData?: JsonValue }).sampleData ?? {}) as JsonValue;
    const pages = Array.from({ length: MOST_PAGES }, (_, i) => i + 1);
    getEngine()
      .compare(
        { template: before.template, data, profile: before.profile },
        { template: after.template, data, profile: after.profile },
        pages,
        PAGE_SCALE * ratio,
      )
      .then(
        (reply) => {
          result = reply.pages;
          const kept = reply.pages.filter((p) => p.before || p.after);
          for (const page of reply.pages) if (!kept.includes(page)) close(page);
          if (live) setDrawn(kept);
          else for (const page of kept) close(page);
        },
        (error: Error) => live && setFailed(error.message),
      );
    return () => {
      live = false;
      for (const page of result) close(page);
    };
  }, []);
  if (failed) {
    return (
      <Alert variant="danger">
        {t('compare.cannotDraw', 'The pages could not be drawn: {failed}', { failed })}
      </Alert>
    );
  }
  if (!drawn) {
    return (
      <p role="status" className="text-sm text-fg-muted">
        {t('compare.drawing', 'Drawing the pages…')}
      </p>
    );
  }
  const changed = drawn.filter((page) => page.share > 0);
  return (
    <section className="grid gap-3" aria-label={t('compare.pages', 'Pages')}>
      <h3 className="font-medium">{t('compare.pages', 'Pages')}</h3>
      <p className="text-sm text-fg-muted" data-testid="pages-summary">
        {changed.length === 0
          ? t('compare.samePages', 'Every page prints the same.')
          : t(
              'compare.changedPages',
              '{changed} of {count, plural, one {# page} other {# pages}} print differently.',
              { changed: changed.length, count: drawn.length },
            )}
      </p>
      {changed.length > 0 && (
        <fieldset className="flex items-center gap-3 text-sm">
          <legend className="sr-only">{t('compare.show', 'Show')}</legend>
          {(
            [
              ['side', t('compare.sideBySide', 'Side by side')],
              ['diff', t('compare.differences', 'Differences')],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="compare-view"
                checked={view === value}
                onChange={() => setView(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {changed.map((page) => (
        <figure key={page.page} className="grid gap-1.5">
          <figcaption className="text-sm font-medium">
            {t('compare.page', 'Page {page}', { page: page.page })}
          </figcaption>
          {view === 'diff' && page.diff ? (
            <Bitmap
              bitmap={page.diff}
              ratio={ratio}
              label={t('compare.diffLabel', 'Page {page} with the differences marked in red', {
                page: page.page,
              })}
            />
          ) : (
            <div className="flex flex-wrap gap-3">
              {([page.before, page.after] as const).map((bitmap, side) => (
                <div key={side === 0 ? 'before' : 'after'} className="grid gap-1">
                  <span className="text-xs text-fg-muted">
                    {side === 0 ? t('compare.older', 'From') : t('compare.newer', 'To')}
                  </span>
                  {bitmap ? (
                    <Bitmap
                      bitmap={bitmap}
                      ratio={ratio}
                      label={t('compare.pageSide', 'Page {page}, {side}', {
                        page: page.page,
                        side: side === 0 ? t('compare.older', 'From') : t('compare.newer', 'To'),
                      })}
                    />
                  ) : (
                    <span className="grid h-24 w-40 place-items-center border border-dashed text-xs text-fg-muted">
                      {t('compare.noPage', 'No page {page}', { page: page.page })}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </figure>
      ))}
    </section>
  );
}
