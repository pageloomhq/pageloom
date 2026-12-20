// The starters of the New template dialog (build item 4.12, adr/0163): Blank and each starter, with its
// first page drawn by the studio's engine from the starter's own sample data. A lazy chunk, loaded when
// the dialog opens.
import { cn, Label, NativeSelect } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import { type StarterSummary, starters } from '../lib/api';

/** CSS width of a card's page. */
const CARD_WIDTH = 132;

/** Drawn first pages by starter ID, kept while the studio is open. */
const drawn = new Map<string, Promise<ImageBitmap | null>>();

function firstPage(starter: StarterSummary): Promise<ImageBitmap | null> {
  let page = drawn.get(starter.id);
  if (!page) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    page = starters
      .get(starter.id)
      .then(({ template }) =>
        getEngine().thumbnail(
          template,
          (template.sampleData ?? {}) as never,
          1,
          (CARD_WIDTH * ratio) / starter.page.width,
        ),
      )
      .then((drawing) => drawing.bitmap)
      .catch(() => {
        drawn.delete(starter.id);
        return null;
      });
    drawn.set(starter.id, page);
  }
  return page;
}

function Thumbnail({ starter }: { starter: StarterSummary }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void firstPage(starter).then((bitmap) => {
      const canvas = ref.current;
      if (!live || !bitmap || !canvas) return;
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, [starter]);
  return (
    <span className="flex h-44 w-full items-start justify-center overflow-hidden rounded-sm border bg-white">
      <canvas
        ref={ref}
        data-testid={`starter-page-${starter.id}`}
        data-ready={ready || undefined}
        className={cn('max-w-full', !ready && 'invisible')}
        style={{ width: CARD_WIDTH }}
      />
    </span>
  );
}

/** `''` stands for a blank template. */
export default function StarterGallery({
  value,
  onChange,
}: {
  value: string;
  onChange(id: string, name: string): void;
}) {
  const list = useQuery({ queryKey: ['starters'], queryFn: starters.list, staleTime: Infinity });
  const styles = [...new Set((list.data ?? []).map((s) => s.style))];
  const [style, setStyle] = useState<string | null>(null);
  // The default style is listed first.
  const shown = style ?? styles[0];
  const options: { id: string; name: string; description: string; starter?: StarterSummary }[] = [
    {
      id: '',
      name: t('starterGallery.blank', 'Blank'),
      description: t('starterGallery.anEmptyA4Page', 'An empty A4 page.'),
    },
    ...(list.data ?? [])
      .filter((s) => s.style === shown)
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        starter: s,
      })),
  ];
  // Native radios: arrow keys move between the starters, and Tab leaves the group.
  return (
    <div className="grid gap-2">
      {styles.length > 1 && (
        <div className="flex items-center gap-2">
          <Label htmlFor="starter-style">{t('starterGallery.style', 'Style')}</Label>
          <NativeSelect
            id="starter-style"
            className="w-44"
            value={shown}
            onChange={(event) => {
              setStyle(event.target.value);
              // The same document in the new style stays chosen.
              const now = list.data?.find((s) => s.id === value);
              const next = list.data?.find(
                (s) => s.layout === now?.layout && s.style === event.target.value,
              );
              if (next) onChange(next.id, next.name);
            }}
          >
            {styles.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <fieldset className="grid max-h-[50dvh] grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-4">
        <legend className="sr-only">{t('starterGallery.startFrom', 'Start from')}</legend>
        {options.map((option) => {
          const key = option.id || 'blank';
          return (
            <label
              key={key}
              className={cn(
                'grid cursor-pointer content-start gap-1.5 rounded-md border p-2 text-start text-sm',
                'hover:bg-surface-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                'has-[:checked]:border-primary has-[:checked]:ring-2 has-[:checked]:ring-primary',
              )}
            >
              <input
                type="radio"
                name="starter"
                className="sr-only"
                value={option.id}
                checked={option.id === value}
                aria-label={option.name}
                aria-describedby={`starter-${key}-about`}
                onChange={() => onChange(option.id, option.id ? option.name : '')}
              />
              {option.starter ? (
                <Thumbnail starter={option.starter} />
              ) : (
                <span className="flex h-44 w-full items-center justify-center rounded-sm border border-dashed bg-white text-fg-muted">
                  <FilePlus2 aria-hidden="true" />
                </span>
              )}
              <span className="font-medium" aria-hidden="true">
                {option.name}
              </span>
              <span id={`starter-${key}-about`} className="text-xs text-fg-muted">
                {option.description}
              </span>
            </label>
          );
        })}
      </fieldset>
      {list.isError ? (
        <p className="text-xs text-fg-muted">
          The starters could not be loaded; Blank still works.
        </p>
      ) : null}
    </div>
  );
}
