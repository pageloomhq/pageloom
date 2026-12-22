// Pictures in the text (docs/specs/rich-text-editor.md, section 8; milestone E4): insert an uploaded
// picture at the caret, select it as one object, resize it with corner handles (its `width` in the
// flow, adr/0153), and set its description and caption in Properties.
import { type Block, type Caption, type TemplateDocument, updateBlock } from '@pageloom/core';
import { Button, Input, Label, NativeSelect } from '@pageloom/ui';
import { ImagePlus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { ApiError, assets } from '../lib/api';
import { UnitField } from './page-setup';
import { useEditor } from './store';
import { insertBlockAtCaret } from './tables';
import { blockOf } from './typing';

type ImageBlock = Extract<Block, { t: 'image' }>;

/** Narrowest a handle drag leaves a picture, in points. */
export const MIN_PICTURE = 12;

export function imageOf(template: TemplateDocument, id: string): ImageBlock | undefined {
  const block = blockOf(template, id);
  return block?.t === 'image' ? block : undefined;
}

/** Uploads a picture and puts it at the caret, selected. Resolves to an error message, if any. */
export async function insertPicture(workspaceId: string, file: File): Promise<string | null> {
  let id: string;
  try {
    ({ id } = await assets.upload(workspaceId, file));
  } catch (error) {
    return error instanceof ApiError
      ? t('ed.images.thePictureCouldNot2', 'The picture could not be added: {message}', {
          message: error.message,
        })
      : t('ed.images.thePictureCouldNot', 'The picture could not be uploaded.');
  }
  const added = insertBlockAtCaret((block) => ({
    id: block,
    t: 'image',
    source: { kind: 'asset', assetId: id },
    alt: '',
  }));
  if (!added) return t('ed.images.putTheCaretIn', 'Put the caret in the text first.');
  useEditor.getState().setText(null);
  useEditor.getState().select(added);
  return null;
}

/**
 * The width a corner drag gives: the picture grows by the pointer's move, twice over when it is
 * centred (both sides move), never narrower than `MIN_PICTURE` or wider than its column.
 */
export function draggedWidth(
  start: number,
  dx: number,
  side: 'left' | 'right',
  centred: boolean,
  column: number,
): number {
  const grow = (side === 'right' ? dx : -dx) * (centred ? 2 : 1);
  return Math.round(Math.min(column, Math.max(MIN_PICTURE, start + grow)) * 100) / 100;
}

const CORNERS = [
  { side: 'left', edge: 'top', cursor: 'nwse-resize' },
  { side: 'right', edge: 'top', cursor: 'nesw-resize' },
  { side: 'left', edge: 'bottom', cursor: 'nesw-resize' },
  { side: 'right', edge: 'bottom', cursor: 'nwse-resize' },
] as const;

/** Corner handles on the selected picture in the flow. */
export function ImageHandles({
  page,
  scale,
  canvasItems,
}: {
  page: PageInfo;
  scale: number;
  canvasItems: ReadonlySet<string>;
}) {
  const selection = useEditor((state) => state.selection);
  const template = useEditor((state) => state.template);
  const [drag, setDrag] = useState<{ start: number; from: number; width: number } | null>(null);
  if (!selection || !template || canvasItems.has(selection)) return null;
  const block = imageOf(template, selection);
  const box = page.boxes.find((found) => found.id === selection && found.picture);
  if (!block || !box?.picture) return null;
  const picture = box.picture;
  const centred = (block.align?.x ?? 'center') === 'center';
  const px = (points: number) => points * scale;
  const width = drag?.width ?? picture.width;
  const height = picture.height * (width / picture.width);
  // The outline grows from the side the picture is aligned to.
  const left =
    picture.x -
    (centred ? (width - picture.width) / 2 : block.align?.x === 'end' ? width - picture.width : 0);
  return (
    <div
      className="absolute outline outline-2 outline-primary"
      data-testid="picture-frame"
      style={{ left: px(left), top: px(picture.y), width: px(width), height: px(height) }}
    >
      {CORNERS.map(({ side, edge, cursor }) => (
        <div
          key={`${side}-${edge}`}
          aria-hidden
          data-testid={`picture-handle-${edge}-${side}`}
          className="pointer-events-auto absolute size-2.5 rounded-[2px] border border-primary bg-surface"
          style={{
            cursor,
            [side]: -5,
            [edge]: -5,
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({ start: picture.width, from: event.clientX, width: picture.width });
          }}
          onPointerMove={(event) => {
            if (!drag) return;
            const dx = (event.clientX - drag.from) / scale;
            setDrag({ ...drag, width: draggedWidth(drag.start, dx, side, centred, box.width) });
          }}
          onPointerUp={() => {
            if (!drag) return;
            setDrag(null);
            if (Math.abs(drag.width - drag.start) < 0.5) return;
            useEditor
              .getState()
              .run((t) => updateBlock(t, { id: block.id, set: { width: drag.width } }));
          }}
          onPointerCancel={() => setDrag(null)}
        />
      ))}
    </div>
  );
}

/** The toolbar's Insert picture button: a file picker, then the upload. */
export function InsertPicture({
  workspaceId,
  disabled,
}: {
  workspaceId: string;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={t('ed.images.insertPicture', 'Insert picture')}
        title={t('ed.images.insertPicture', 'Insert picture')}
        disabled={disabled || busy}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => input.current?.click()}
      >
        <ImagePlus />
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp,image/tiff"
        className="hidden"
        data-testid="picture-file"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          setBusy(true);
          setProblem(await insertPicture(workspaceId, file));
          setBusy(false);
        }}
      />
      {problem && (
        <span role="alert" className="ms-1 text-sm text-danger">
          {problem}
        </span>
      )}
    </>
  );
}

/** The width a picture is given when text first wraps beside it, in points. */
const WRAP_WIDTH = 150;

const NEW_CAPTION: Caption = { kind: 'figure', position: 'below', runs: [], numbered: true };

const captionText = (caption: Caption | undefined) =>
  (caption?.runs ?? []).map((run) => (run.r === 'text' ? run.text : '')).join('');

/** Properties of a picture: width in the flow, description and caption. */
export function PictureProperties({ block, inFlow }: { block: ImageBlock; inFlow: boolean }) {
  const unit = useEditor((state) => state.unit);
  const run = useEditor((state) => state.run);
  const altId = useId();
  const captionId = useId();
  const positionId = useId();
  const wrapId = useId();
  const set = (values: Record<string, unknown>) =>
    run((t) => updateBlock(t, { id: block.id, set: values }));
  const unset = (key: string) => run((t) => updateBlock(t, { id: block.id, unset: [key] }));
  const caption = block.caption;
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <p className="text-sm text-fg-muted">
          {block.source.kind === 'url'
            ? t(
                'ed.images.linkedFetchedFromIts',
                'Linked: fetched from its link each time a PDF is made.',
              )
            : t('ed.images.fromTheAssetLibrary', 'From the asset library.')}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => useEditor.getState().setLeftTab('assets')}
        >
          {t('ed.images.replaceFromTheLibrary', 'Replace from the library…')}
        </Button>
      </div>
      {inFlow && (
        <div className="grid gap-1">
          <UnitField
            label={t('ed.images.width', 'Width')}
            points={block.width ?? 0}
            unit={unit}
            onCommit={(width) => (width > 0 ? set({ width }) : unset('width'))}
          />
          {block.width !== undefined ? (
            <Button variant="outline" size="sm" className="w-fit" onClick={() => unset('width')}>
              {t('ed.images.ownSize', 'Own size')}
            </Button>
          ) : (
            <p className="text-sm text-fg-muted">
              {t('ed.images.shownAtItsOwn', 'Shown at its own size, within the column.')}
            </p>
          )}
        </div>
      )}
      {inFlow && (
        <div className="grid gap-1">
          <Label htmlFor={wrapId}>{t('ed.images.wrapText', 'Wrap text')}</Label>
          <NativeSelect
            id={wrapId}
            value={block.wrap?.side ?? 'none'}
            onChange={(event) => {
              const side = event.target.value;
              if (side === 'none') unset('wrap');
              // Text wraps beside a picture of a set width.
              else
                set({
                  wrap: { ...block.wrap, side },
                  ...(block.width === undefined && { width: WRAP_WIDTH }),
                });
            }}
          >
            <option value="none">{t('ed.images.noWrap', 'No wrap')}</option>
            <option value="left">{t('ed.images.wrapLeft', 'Picture on the left')}</option>
            <option value="right">{t('ed.images.wrapRight', 'Picture on the right')}</option>
          </NativeSelect>
          {block.wrap && (
            <p className="text-sm text-fg-muted">
              {t(
                'ed.images.wrapHelp',
                'The paragraphs after it wrap beside it, and stay on its page.',
              )}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={altId}>{t('ed.images.description', 'Description')}</Label>
        <Input
          id={altId}
          key={`alt-${block.id}-${block.alt ?? ''}`}
          defaultValue={block.alt ?? ''}
          placeholder={t(
            'ed.images.whatThePictureShows',
            'What the picture shows, for screen readers',
          )}
          onBlur={(event) => {
            if (event.target.value !== (block.alt ?? '')) set({ alt: event.target.value });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={captionId}>{t('ed.images.caption', 'Caption')}</Label>
        <Input
          id={captionId}
          key={`caption-${block.id}-${captionText(caption)}`}
          defaultValue={captionText(caption)}
          placeholder={t('ed.images.noCaption', 'No caption')}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value === captionText(caption)) return;
            if (!value) unset('caption');
            else
              set({ caption: { ...(caption ?? NEW_CAPTION), runs: [{ r: 'text', text: value }] } });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        {caption && (
          <>
            <Label htmlFor={positionId}>{t('ed.images.captionPosition', 'Caption position')}</Label>
            <NativeSelect
              id={positionId}
              value={caption.position}
              onChange={(event) =>
                set({
                  caption: { ...caption, position: event.target.value as Caption['position'] },
                })
              }
            >
              <option value="below">{t('ed.images.below', 'Below')}</option>
              <option value="above">{t('ed.images.above', 'Above')}</option>
            </NativeSelect>
          </>
        )}
      </div>
    </div>
  );
}
