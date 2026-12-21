// The template marketplace (7.x, adr/0224): templates other workspaces shared, most installed first.
// Installing copies the listed version, with its pictures and fonts, into this workspace. Free.
import { Alert, Badge, Button, Input, Label, NativeSelect } from '@pageloom/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { createLazyRoute, useNavigate, useParams } from '@tanstack/react-router';
import { Download, Search, Store } from 'lucide-react';
import { useId, useState } from 'react';
import { t } from '../i18n';
import {
  ApiError,
  type ListingInfo,
  MARKETPLACE_CATEGORIES,
  type MarketplaceCategory,
  marketplace,
} from '../lib/api';
import { categoryName } from '../marketplace/categories';

function MarketplacePage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/marketplace' });
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<MarketplaceCategory | ''>('');
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const ids = { q: useId(), category: useId(), sort: useId() };
  const list = useInfiniteQuery({
    queryKey: ['marketplace', workspaceId, q, category, sort],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      marketplace.catalogue(workspaceId, { q, category, sort, page: pageParam }),
    getNextPageParam: (last) => (last.more ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('marketplace.title', 'Marketplace')}</h1>
      </div>
      <p className="text-sm text-fg-muted">
        {t(
          'marketplace.intro',
          'Templates other workspaces share. Installing one copies it, with its pictures and fonts, into this workspace, free. Share your own from a template’s page.',
        )}
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        aria-label={t('marketplace.searchTemplates', 'Search templates')}
        onSubmit={(event) => {
          event.preventDefault();
          setQ(typed.trim());
        }}
      >
        <div className="grid min-w-56 flex-1 gap-1">
          <Label htmlFor={ids.q}>{t('marketplace.search', 'Search')}</Label>
          <Input
            id={ids.q}
            value={typed}
            maxLength={100}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden /> {t('marketplace.find', 'Find')}
        </Button>
        <div className="grid gap-1">
          <Label htmlFor={ids.category}>{t('marketplace.category', 'Category')}</Label>
          <NativeSelect
            id={ids.category}
            value={category}
            onChange={(e) => setCategory(e.target.value as MarketplaceCategory | '')}
          >
            <option value="">{t('marketplace.all', 'All')}</option>
            {MARKETPLACE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryName(c)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1">
          <Label htmlFor={ids.sort}>{t('marketplace.sort', 'Order')}</Label>
          <NativeSelect
            id={ids.sort}
            value={sort}
            onChange={(e) => setSort(e.target.value as 'popular' | 'new')}
          >
            <option value="popular">{t('marketplace.popular', 'Most installed')}</option>
            <option value="new">{t('marketplace.newest', 'Newest')}</option>
          </NativeSelect>
        </div>
      </form>
      {list.isError && (
        <Alert variant="danger">
          {list.error instanceof ApiError
            ? list.error.message
            : t('marketplace.failed', 'Something went wrong.')}
        </Alert>
      )}
      {list.isSuccess && items.length === 0 && (
        <Alert>
          <Store aria-hidden className="me-2 inline size-4" />
          {t('marketplace.none', 'No templates found.')}
        </Alert>
      )}
      <ul
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        aria-label={t('marketplace.templates', 'Templates')}
      >
        {items.map((item) => (
          <Card key={item.id} workspaceId={workspaceId} item={item} />
        ))}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="outline"
          className="justify-self-center"
          onClick={() => list.fetchNextPage()}
          disabled={list.isFetchingNextPage}
        >
          {t('marketplace.more', 'Show more')}
        </Button>
      )}
    </div>
  );
}

function Card({ workspaceId, item }: { workspaceId: string; item: ListingInfo }) {
  const navigate = useNavigate();
  const install = useMutation({
    mutationFn: () => marketplace.install(workspaceId, item.id),
    onSuccess: (created) =>
      navigate({
        to: '/w/$workspaceId/templates/$templateId',
        params: { workspaceId, templateId: created.id },
      }),
  });
  return (
    <li className="grid content-start gap-2 rounded-md border bg-surface p-3">
      <div className="flex aspect-[3/4] items-start justify-center overflow-hidden rounded border bg-white">
        <img
          src={marketplace.previewUrl(workspaceId, item.id)}
          alt={t('marketplace.firstPage', 'First page of {name}', { name: item.name })}
          className="w-full"
          loading="lazy"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <h2 className="font-medium">{item.name}</h2>
        {item.mine && <Badge variant="outline">{t('marketplace.yours', 'Yours')}</Badge>}
      </div>
      <p className="text-sm">{item.summary}</p>
      <p className="text-xs text-fg-muted">
        {t(
          'marketplace.byline',
          '{category} · by {publisher} · {installs, plural, one {# install} other {# installs}}',
          {
            category: categoryName(item.category),
            publisher: item.publisher,
            installs: item.installs,
          },
        )}
      </p>
      {install.error && (
        <Alert variant="danger">
          {install.error instanceof ApiError
            ? install.error.message
            : t('marketplace.failed', 'Something went wrong.')}
        </Alert>
      )}
      <Button
        size="sm"
        className="justify-self-start"
        onClick={() => install.mutate()}
        disabled={install.isPending}
        aria-label={t('marketplace.installName', 'Install {name}', { name: item.name })}
      >
        <Download aria-hidden />{' '}
        {install.isPending
          ? t('marketplace.installing', 'Installing…')
          : t('marketplace.install', 'Install')}
      </Button>
    </li>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/marketplace')({ component: MarketplacePage });
