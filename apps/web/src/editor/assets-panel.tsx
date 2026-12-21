// The asset library (build item 4.10, images milestone I4; docs/specs/images-assets-design.md): the
// workspace's pictures as thumbnails, searchable, with uploads (picker or drop), insert at the caret
// or on the canvas, replace the selected picture, download the original, and delete.
import {
  Badge,
  Button,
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
  DropdownMenuTrigger,
  Input,
} from '@pageloom/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { MoreHorizontal, Search, Upload } from 'lucide-react';
import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type AssetInfo, assets, blobUrlOf, embedded } from '../lib/api';
import { assetsIn, insertAsset, replacePicture, selectedPicture } from './assets';
import { useEditor } from './store';

/** An asset file's address: the API's, or, embedded (adr/0194), a blob fetched with the embed token. */
function useAssetSrc(url: string): string | undefined {
  const [blob, setBlob] = useState<string>();
  useEffect(() => {
    if (!embedded()) return;
    let made: string | undefined;
    let gone = false;
    void blobUrlOf(url).then(
      (href) => {
        made = href;
        if (gone) URL.revokeObjectURL(href);
        else setBlob(href);
      },
      () => {},
    );
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  return embedded() ? blob : url;
}

async function downloadOriginal(url: string, name: string) {
  const href = await blobUrlOf(url);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export const PICTURE_TYPES =
  'image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp,image/tiff';

const sizeText = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Uploads files one by one; resolves to a message for each that failed. */
export async function uploadAll(workspaceId: string, files: File[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    try {
      await assets.upload(workspaceId, file);
    } catch (error) {
      problems.push(
        t('ed.assetsPanel.text', '{name}: {failed}', {
          name: file.name,
          failed:
            error instanceof ApiError
              ? error.message
              : t('ed.assetsPanel.theUploadFailed', 'the upload failed'),
        }),
      );
    }
  }
  return problems;
}

function AssetTile({
  workspaceId,
  asset,
  used,
  picture,
  onDelete,
}: {
  workspaceId: string;
  asset: AssetInfo;
  used: boolean;
  picture: string | null;
  onDelete(asset: AssetInfo): void;
}) {
  const thumb = useAssetSrc(assets.content(workspaceId, asset.id, 'thumb'));
  return (
    <li className="group relative grid gap-1" data-asset={asset.id}>
      <button
        type="button"
        className="grid aspect-square place-items-center overflow-hidden rounded-md border bg-surface-muted hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
        aria-label={t('ed.assetsPanel.insert2', 'Insert {name}', { name: asset.name })}
        title={t('ed.assetsPanel.px', '{name}, {width} × {height} px, {size}', {
          name: asset.name,
          width: asset.width,
          height: asset.height,
          size: sizeText(asset.bytes),
        })}
        // The text keeps its caret, so the picture goes where it was.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!insertAsset(asset)) {
            useEditor.setState({
              problem: t(
                'ed.assetsPanel.clickInTheText',
                'Click in the text, or select a block, to say where the picture goes.',
              ),
            });
          }
        }}
      >
        <img
          src={thumb}
          alt=""
          loading="lazy"
          draggable={false}
          className="max-h-full max-w-full object-contain"
        />
      </button>
      {used && (
        <Badge
          variant="neutral"
          className="pointer-events-none absolute top-1 start-1 px-1 text-[10px]"
          title={t('ed.assetsPanel.thisTemplateUsesIt', 'This template uses it')}
        >
          {t('ed.assetsPanel.used', 'Used')}
        </Badge>
      )}
      <div className="flex min-w-0 items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-xs" title={asset.name}>
          {asset.name}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 shrink-0"
              aria-label={t('ed.assetsPanel.moreFor', 'More for {name}', { name: asset.name })}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => insertAsset(asset)}>
              {t('ed.assetsPanel.insert', 'Insert')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!picture}
              onSelect={() => picture && replacePicture(picture, asset.id)}
            >
              {t('ed.assetsPanel.replaceTheSelectedPicture', 'Replace the selected picture')}
            </DropdownMenuItem>
            {embedded() ? (
              <DropdownMenuItem
                onSelect={() =>
                  void downloadOriginal(
                    assets.content(workspaceId, asset.id, 'original'),
                    asset.name,
                  )
                }
              >
                {t('ed.assetsPanel.downloadTheOriginal', 'Download the original')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem asChild>
                <a href={assets.content(workspaceId, asset.id, 'original')} download={asset.name}>
                  {t('ed.assetsPanel.downloadTheOriginal', 'Download the original')}
                </a>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="text-danger" onSelect={() => onDelete(asset)}>
              {t('ed.assetsPanel.delete', 'Delete…')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

export function AssetsPanel() {
  const { workspaceId } = useParams({ strict: false }) as { workspaceId: string };
  const template = useEditor((state) => state.template);
  const selection = useEditor((state) => state.selection);
  const picture = selectedPicture(template, selection);
  const used = useMemo(() => assetsIn(template), [template]);
  const queryClient = useQueryClient();
  const searchId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);
  const [deleting, setDeleting] = useState<AssetInfo | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const list = useInfiniteQuery({
    queryKey: ['assets', workspaceId, debounced],
    queryFn: ({ pageParam }) =>
      assets.list(workspaceId, {
        ...(debounced && { q: debounced }),
        ...(pageParam && { before: pageParam }),
        limit: 48,
      }),
    initialPageParam: '',
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const shown = list.data?.pages.flatMap((page) => page.assets) ?? [];

  const add = async (files: File[]) => {
    const pictures = files.filter((file) => file.type.startsWith('image/'));
    if (pictures.length === 0) {
      setProblems(
        files.length
          ? [t('ed.assetsPanel.onlyPictureFilesCan', 'Only picture files can be added here.')]
          : [],
      );
      return;
    }
    setBusy(true);
    setProblems(await uploadAll(workspaceId, pictures));
    setBusy(false);
    await queryClient.invalidateQueries({ queryKey: ['assets', workspaceId] });
  };

  const remove = useMutation({
    mutationFn: (asset: AssetInfo) => assets.remove(workspaceId, asset.id),
    onSuccess: async () => {
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: ['assets', workspaceId] });
    },
  });

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropping(false);
    void add([...event.dataTransfer.files]);
  };

  return (
    <section
      aria-label={t('ed.assetsPanel.assetLibrary', 'Asset library')}
      className={cn('grid gap-3 p-3', dropping && 'outline-2 outline-dashed outline-primary')}
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={onDrop}
    >
      <p className="text-sm text-fg-muted">
        {picture
          ? t(
              'ed.assetsPanel.aPictureIsSelected',
              'A picture is selected: use a picture’s menu to replace it.',
            )
          : t(
              'ed.assetsPanel.clickAPictureTo',
              'Click a picture to put it at the caret, or drop files here to add them.',
            )}
      </p>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-2 size-4 -translate-y-1/2 text-fg-muted"
          />
          <label htmlFor={searchId} className="sr-only">
            {t('ed.assetsPanel.searchAssets', 'Search assets')}
          </label>
          <Input
            id={searchId}
            type="search"
            className="ps-8"
            placeholder={t('ed.assetsPanel.search', 'Search')}
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('ed.assetsPanel.uploadPictures', 'Upload pictures')}
          title={t('ed.assetsPanel.uploadPictures', 'Upload pictures')}
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <Upload />
        </Button>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={PICTURE_TYPES}
          className="hidden"
          data-testid="asset-files"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            void add(files);
          }}
        />
      </div>
      {busy && (
        <p role="status" className="text-sm text-fg-muted">
          {t('ed.assetsPanel.uploading', 'Uploading…')}
        </p>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="grid gap-1 text-sm text-danger">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {list.isError && (
        <p role="alert" className="text-sm text-danger">
          The assets could not be loaded: {(list.error as Error).message}
        </p>
      )}
      <ul aria-label={t('ed.assetsPanel.pictures', 'Pictures')} className="grid grid-cols-2 gap-2">
        {shown.map((asset) => (
          <AssetTile
            key={asset.id}
            workspaceId={workspaceId}
            asset={asset}
            used={used.has(asset.id)}
            picture={picture}
            onDelete={setDeleting}
          />
        ))}
      </ul>
      {list.isSuccess && shown.length === 0 && (
        <p className="text-sm text-fg-muted">
          {debounced
            ? t('ed.assetsPanel.noPicturesMatch', 'No pictures match.')
            : t('ed.assetsPanel.noPicturesYetUpload', 'No pictures yet. Upload one to start.')}
        </p>
      )}
      {list.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('ed.assetsPanel.showMore', 'Show more')}
        </Button>
      )}
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            remove.reset();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>
              {deleting && used.has(deleting.id)
                ? t(
                    'ed.assetsPanel.thisTemplateUsesIt2',
                    'This template uses it: its draft will show a grey box until you pick another picture.',
                  )
                : t(
                    'ed.assetsPanel.itLeavesTheLibrary',
                    'It leaves the library. Templates already published with it still print it.',
                  )}
            </DialogDescription>
          </DialogHeader>
          {remove.isError && (
            <p role="alert" className="text-sm text-danger">
              {remove.error instanceof ApiError && remove.error.code === 'ASSET_IN_USE'
                ? t(
                    'ed.assetsPanel.aPublishedTemplateVersion',
                    'A published template version uses this picture, so it stays in the library.',
                  )
                : t('ed.assetsPanel.itCouldNotBe', 'It could not be deleted: {message}', {
                    message: (remove.error as Error).message,
                  })}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t('ed.assetsPanel.keepIt', 'Keep it')}
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting)}
            >
              {t('ed.assetsPanel.delete2', 'Delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
