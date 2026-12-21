// The template page's marketplace section (adr/0224): list a published version for any workspace to
// install a copy of, see its installs, or take it off. The picture of its first page is drawn here,
// by the engine, from the version's sample data.
import { Alert, Badge, Button, Input, Label, NativeSelect } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import {
  ApiError,
  MARKETPLACE_CATEGORIES,
  type MarketplaceCategory,
  marketplace,
  templates,
} from '../lib/api';
import { categoryName } from './categories';

/** Width of the first page's picture, in pixels (A4 is about 430). */
const PREVIEW_WIDTH = 430;

/** The first page of a version as base64 PNG. */
async function firstPage(template: unknown): Promise<string> {
  const data = ((template as { sampleData?: unknown }).sampleData ?? {}) as never;
  const page = (template as { page?: { width?: number } }).page;
  const scale = PREVIEW_WIDTH / (page?.width ?? 595);
  const { bitmap } = await getEngine().thumbnail(template, data, 1, scale);
  if (!bitmap) throw new Error(t('listing.noPicture', 'The first page could not be drawn.'));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error(t('listing.noPicture', 'The first page could not be drawn.'));
  let text = '';
  const bytes = new Uint8Array(await blob.arrayBuffer());
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export function ListingSection({
  workspaceId,
  templateId,
  versions,
}: {
  workspaceId: string;
  templateId: string;
  /** Published version numbers, newest first. */
  versions: number[];
}) {
  const client = useQueryClient();
  const key = ['templates', workspaceId, 'listing', templateId];
  const current = useQuery({
    queryKey: key,
    queryFn: () =>
      marketplace.listing(workspaceId, templateId).catch((error) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }),
  });
  const [version, setVersion] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState<MarketplaceCategory>('other');
  const [tags, setTags] = useState('');
  const [agree, setAgree] = useState(false);
  const [editing, setEditing] = useState(false);
  const ids = {
    version: useId(),
    summary: useId(),
    category: useId(),
    tags: useId(),
    agree: useId(),
  };
  const chosen = Number(version || versions[0]);
  const list = useMutation({
    mutationFn: async () => {
      const detail = await templates.version(workspaceId, templateId, chosen);
      return marketplace.list(workspaceId, templateId, {
        version: chosen,
        summary: summary.trim(),
        category,
        tags: [
          ...new Set(
            tags
              .split(',')
              .map((tag) => tag.trim().toLowerCase())
              .filter(Boolean),
          ),
        ].slice(0, 8),
        preview: await firstPage(detail.template),
        agree: true,
      });
    },
    onSuccess: (listed) => {
      client.setQueryData(key, listed);
      setEditing(false);
    },
  });
  const unlist = useMutation({
    mutationFn: () => marketplace.unlist(workspaceId, templateId),
    onSuccess: () => client.setQueryData(key, null),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (agree && summary.trim()) list.mutate();
  };
  const listed = current.data;
  const error = list.error ?? unlist.error;
  return (
    <section aria-labelledby="marketplace" className="grid gap-3">
      <h2 id="marketplace" className="flex items-center gap-2 text-lg font-semibold">
        <Store aria-hidden className="size-5" /> {t('listing.title', 'Marketplace')}
      </h2>
      {listed && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="success">{t('listing.listed', 'Listed')}</Badge>
          <span>
            {t(
              'listing.listedVersion',
              'Version {version} · {installs, plural, one {# install} other {# installs}}',
              {
                version: listed.version,
                installs: listed.installs,
              },
            )}
          </span>
          <span className="ms-auto" />
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSummary(listed.summary);
              setCategory(listed.category);
              setTags(listed.tags.join(', '));
              setEditing(true);
            }}
          >
            {t('listing.change', 'Change')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => unlist.mutate()}
            disabled={unlist.isPending}
          >
            {t('listing.unlist', 'Take off the marketplace')}
          </Button>
        </div>
      )}
      {current.data === null && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span>
            {versions.length === 0
              ? t('listing.publishFirst', 'Publish a version to share it on the marketplace.')
              : t(
                  'listing.notListed',
                  'Share a published version for any workspace to install a copy of. Free.',
                )}
          </span>
          {versions.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="ms-auto"
              onClick={() => setEditing(true)}
            >
              {t('listing.listIt', 'List on the marketplace')}
            </Button>
          )}
        </div>
      )}
      {editing && (
        <form
          className="grid gap-3 rounded-md border p-3"
          aria-label={t('listing.formLabel', 'Marketplace listing')}
          onSubmit={submit}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label htmlFor={ids.version}>{t('listing.version', 'Version')}</Label>
              <NativeSelect
                id={ids.version}
                value={String(chosen)}
                onChange={(e) => setVersion(e.target.value)}
              >
                {versions.map((n) => (
                  <option key={n} value={n}>
                    {t('listing.versionN', 'Version {n}', { n })}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1">
              <Label htmlFor={ids.category}>{t('listing.category', 'Category')}</Label>
              <NativeSelect
                id={ids.category}
                value={category}
                onChange={(e) => setCategory(e.target.value as MarketplaceCategory)}
              >
                {MARKETPLACE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryName(c)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="grid gap-1">
            <Label htmlFor={ids.summary}>{t('listing.summary', 'One line about it')}</Label>
            <Input
              id={ids.summary}
              value={summary}
              required
              maxLength={160}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={ids.tags}>{t('listing.tags', 'Tags (comma-separated, up to 8)')}</Label>
            <Input id={ids.tags} value={tags} onChange={(e) => setTags(e.target.value)} />
          </div>
          <div className="flex items-start gap-2">
            <input
              id={ids.agree}
              type="checkbox"
              className="mt-1"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
            />
            <Label htmlFor={ids.agree} className="font-normal">
              {t(
                'listing.agree',
                'This workspace owns this design, its pictures and fonts, and lets anyone use copies of it.',
              )}
            </Label>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!agree || !summary.trim() || list.isPending}>
              {list.isPending
                ? t('listing.listing', 'Listing…')
                : listed
                  ? t('listing.save', 'Save listing')
                  : t('listing.listIt', 'List on the marketplace')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              {t('listing.cancel', 'Cancel')}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <Alert variant="danger">
          {error instanceof ApiError || error instanceof Error
            ? error.message
            : t('listing.failed', 'That did not work.')}
        </Alert>
      )}
    </section>
  );
}
