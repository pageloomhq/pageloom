// The template list as cards or rows. A card has the template's first page, drawn by the studio's engine from the draft and
// its sample data. A lazy chunk: the templates page is in the entry chunk, the engine is not.
import {
  Badge,
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { Link } from '@tanstack/react-router';
import { CodeXml } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import { assets, type TemplateSummary, templates } from '../lib/api';
import { timeAgo } from '../lib/format';

/** CSS width of a card's page. */
const PAGE_WIDTH = 176;

type Picture = ImageBitmap | null;

/** Drawn first pages by template and draft revision, kept while the studio is open. */
const drawn = new Map<string, Promise<Picture>>();
/** One page at a time, so that opening the list does not hold the network and the worker up. */
let last: Promise<unknown> = Promise.resolve();

async function draw(workspaceId: string, id: string): Promise<Picture> {
  const { draft } = await templates.get(workspaceId, id);
  const engine = getEngine();
  engine.setAssets(assets.base(workspaceId));
  const data = ((draft as { sampleData?: unknown }).sampleData ?? {}) as never;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  // Drawn as if the page were A4 wide, and once more for a page much narrower, such as a receipt.
  const wide = PAGE_WIDTH * ratio;
  const scale = wide / 595;
  const { bitmap } = await engine.thumbnail(draft, data, 1, scale);
  if (bitmap && bitmap.width < wide * 0.8)
    return (await engine.thumbnail(draft, data, 1, (scale * wide) / bitmap.width)).bitmap;
  return bitmap;
}

function firstPage(workspaceId: string, template: TemplateSummary, wanted: () => boolean) {
  const key = `${template.id}@${template.draftRevision}`;
  let picture = drawn.get(key);
  if (!picture) {
    picture = last.then(() => {
      // Scrolled past, or another folder chosen, while it waited its turn.
      if (!wanted()) {
        drawn.delete(key);
        return null;
      }
      return draw(workspaceId, template.id);
    });
    // A template that cannot be drawn keeps its empty page; opening it says why.
    picture = picture.catch(() => null);
    last = picture;
    drawn.set(key, picture);
  }
  return picture;
}

function FirstPage({ workspaceId, template }: { workspaceId: string; template: TemplateSummary }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let live = true;
    let seen = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        seen = entry?.isIntersecting ?? false;
        if (!seen) return;
        void firstPage(workspaceId, template, () => live && seen).then((bitmap) => {
          if (!live || !bitmap) return;
          observer.disconnect();
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
          setReady(true);
        });
      },
      { rootMargin: '200px' },
    );
    observer.observe(canvas);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [workspaceId, template]);
  return (
    <canvas
      ref={ref}
      width={595}
      height={842}
      data-testid={`template-page-${template.id}`}
      data-ready={ready || undefined}
      className={cn(
        'h-auto max-h-none bg-white shadow-page transition-opacity duration-(--pl-duration-slow)',
        !ready && 'opacity-60',
      )}
      style={{ width: PAGE_WIDTH }}
    />
  );
}

function environmentBadges(template: TemplateSummary) {
  const { staging, production } = template.environments;
  return (
    <span className="flex flex-wrap gap-1">
      {production !== null && (
        <Badge variant="success">
          {t('templates.productionV', 'production v{production}', { production })}
        </Badge>
      )}
      {staging !== null && (
        <Badge variant="outline">
          {t('templates.stagingV', 'staging v{staging}', { staging })}
        </Badge>
      )}
      {production === null && staging === null && (
        <Badge>
          {template.latestVersion === null
            ? t('templates.draftOnly', 'Draft only')
            : t('templates.notDeployed', 'v{version} not deployed', {
                version: template.latestVersion,
              })}
        </Badge>
      )}
    </span>
  );
}

interface ListProps {
  workspaceId: string;
  list: readonly TemplateSummary[];
  busy: boolean;
  actions(template: TemplateSummary): ReactNode;
}

function Cards({ workspaceId, list, busy, actions }: ListProps) {
  return (
    <ul
      className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4"
      aria-label={t('templates.templates', 'Templates')}
      aria-busy={busy}
    >
      {list.map((template) => (
        <li
          key={template.id}
          className="group flex flex-col overflow-hidden rounded-lg border bg-surface shadow-sm transition-[box-shadow,border-color] duration-(--pl-duration-normal) hover:border-primary/40 hover:shadow-md"
        >
          <Link
            to="/w/$workspaceId/templates/$templateId/edit"
            params={{ workspaceId, templateId: template.id }}
            aria-label={t('templates.openInEditor', 'Open {name} in the editor', {
              name: template.name,
            })}
            className="relative flex h-48 justify-center overflow-hidden bg-canvas pt-5 outline-ring -outline-offset-2"
          >
            {template.kind === 'html' ? (
              <CodeXml className="mt-12 size-10 text-fg-muted" aria-hidden />
            ) : (
              <span className="transition-[translate] duration-(--pl-duration-slow) ease-(--pl-ease) group-hover:-translate-y-1.5">
                <FirstPage workspaceId={workspaceId} template={template} />
              </span>
            )}
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-2 border-t p-3">
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <Link
                  to="/w/$workspaceId/templates/$templateId"
                  params={{ workspaceId, templateId: template.id }}
                  className="block truncate font-medium transition-colors duration-(--pl-duration-fast) hover:text-primary"
                >
                  {template.name}
                </Link>
                <p className="truncate text-xs text-fg-muted">
                  {[template.folder.split('/').join(' / '), timeAgo(template.updatedAt)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {actions(template)}
            </div>
            <div className="flex flex-wrap gap-1">
              {environmentBadges(template)}
              {template.kind === 'html' && <Badge variant="outline">HTML</Badge>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Rows({ workspaceId, list, busy, actions }: ListProps) {
  return (
    <Table aria-busy={busy}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('templates.name', 'Name')}</TableHead>
          <TableHead>{t('templates.folder', 'Folder')}</TableHead>
          <TableHead>{t('templates.tags', 'Tags')}</TableHead>
          <TableHead>{t('templates.serving', 'Serving')}</TableHead>
          <TableHead>{t('templates.changed', 'Changed')}</TableHead>
          <TableHead>
            <span className="sr-only">{t('templates.actions', 'Actions')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((template) => (
          <TableRow key={template.id}>
            <TableCell>
              <Link
                to="/w/$workspaceId/templates/$templateId"
                params={{ workspaceId, templateId: template.id }}
                className="font-medium transition-colors duration-(--pl-duration-fast) hover:text-primary"
              >
                {template.name}
              </Link>
              {template.kind === 'html' && (
                <Badge variant="outline" className="ms-2">
                  HTML
                </Badge>
              )}
            </TableCell>
            <TableCell className="text-fg-muted">{template.folder || '—'}</TableCell>
            <TableCell>
              <span className="flex flex-wrap gap-1">
                {template.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
              </span>
            </TableCell>
            <TableCell>{environmentBadges(template)}</TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">
              {timeAgo(template.updatedAt)}
            </TableCell>
            <TableCell className="text-end">{actions(template)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function TemplateList({ rows, ...props }: ListProps & { rows: boolean }) {
  return rows ? <Rows {...props} /> : <Cards {...props} />;
}
