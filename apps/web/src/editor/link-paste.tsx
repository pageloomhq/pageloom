// Pasting a picture's link (images design, section 2; milestone I4): the editor asks whether to "Save
// a copy" (default: the api fetches it once, safely, into the asset library) or "Keep it linked" (the
// template keeps the link and each PDF fetches it). A link to a web page stays text, as a link.
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pageloom/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { ApiError, assets } from '../lib/api';
import { insertAsset, insertPictureSource, START_BOX } from './assets';
import { pasteBlocks } from './clipboard';
import { LINK_LOOK } from './popups';

const PICTURE_ENDINGS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.bmp',
  '.tif',
  '.tiff',
];

/** An http(s) URL, or null. */
function linkOf(value: string): URL | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** True if the link's path ends as a picture file's name does. */
export function looksLikePicture(url: URL): boolean {
  const path = url.pathname.toLowerCase();
  return PICTURE_ENDINGS.some((ending) => path.endsWith(ending));
}

/**
 * What a paste of a link is: `picture` (a picture's link, or the one `<img>` of the pasted HTML),
 * `page` (any other single link, pasted as linked text) or null when it is not just a link.
 */
export function pastedLink(
  plain: string,
  pictureSources: readonly string[],
): { kind: 'picture' | 'page'; url: string } | null {
  const only = pictureSources.length === 1 ? linkOf(pictureSources[0] as string) : null;
  const typed = linkOf(plain);
  if (only && (!plain.trim() || typed?.href === only.href))
    return { kind: 'picture', url: only.href };
  if (!typed) return null;
  return { kind: looksLikePicture(typed) ? 'picture' : 'page', url: typed.href };
}

/** The `<img src>` links of pasted HTML (in the browser; none elsewhere). */
export function pictureSourcesOf(html: string): string[] {
  if (!html || typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Only an HTML paste that is a picture alone (no other words) counts.
  if ((doc.body.textContent ?? '').trim()) return [];
  return [...doc.images].map((img) => img.getAttribute('src') ?? '').filter(Boolean);
}

/** Pastes a link as linked text at the caret. */
export function pasteLinkText(url: string): boolean {
  return pasteBlocks([
    {
      id: 'link',
      t: 'paragraph',
      runs: [{ r: 'text', text: url, marks: { link: url, ...LINK_LOOK } }],
    },
  ]);
}

export const useLinkPaste = create<{ url: string | null }>(() => ({ url: null }));

/** Asks how to paste a picture's link. */
export const askLinkPaste = (url: string) => useLinkPaste.setState({ url });

export function LinkPasteDialog({ workspaceId }: { workspaceId: string }) {
  const url = useLinkPaste((state) => state.url);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const secure = url?.startsWith('https://') ?? false;
  const close = () => {
    useLinkPaste.setState({ url: null });
    setProblem(null);
    setBusy(false);
  };
  const saveCopy = async () => {
    if (!url) return;
    setBusy(true);
    setProblem(null);
    try {
      const asset = await assets.importUrl(workspaceId, url);
      void queryClient.invalidateQueries({ queryKey: ['assets', workspaceId] });
      close();
      insertAsset(asset);
    } catch (error) {
      setBusy(false);
      setProblem(
        error instanceof ApiError
          ? t('ed.linkPaste.thePictureCouldNot2', 'The picture could not be copied: {message}', {
              message: error.message,
            })
          : t('ed.linkPaste.thePictureCouldNot', 'The picture could not be copied.'),
      );
    }
  };
  const keepLinked = () => {
    if (!url) return;
    close();
    insertPictureSource({ kind: 'url', url }, { w: START_BOX, h: START_BOX * 0.75 });
  };
  const asText = () => {
    if (!url) return;
    close();
    pasteLinkText(url);
  };
  return (
    <Dialog open={url !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent onCloseAutoFocus={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('ed.linkPaste.pasteAPictureLink', 'Paste a picture link')}</DialogTitle>
          <DialogDescription className="break-all">{url}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2 text-sm">
          <li>
            <strong>{t('ed.linkPaste.saveACopy', 'Save a copy')}</strong>
            {t(
              'ed.linkPaste.thePictureIsCopied',
              ': the picture is copied into the asset library once. The template no longer depends on the website.',
            )}
          </li>
          <li>
            <strong>{t('ed.linkPaste.keepItLinked', 'Keep it linked')}</strong>
            {t(
              'ed.linkPaste.eachPdfFetchesThe',
              ': each PDF fetches the picture when it is made, so it shows the latest version. A PDF never changes after it is made.',
            )}
          </li>
        </ul>
        {!secure && (
          <p className="text-sm text-fg-muted">
            {t('ed.linkPaste.onlyHttpsLinksCan', 'Only https links can be kept linked.')}
          </p>
        )}
        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={asText}>
            {t('ed.linkPaste.pasteAsALink', 'Paste as a link')}
          </Button>
          <Button variant="outline" disabled={busy || !secure} onClick={keepLinked}>
            {t('ed.linkPaste.keepItLinked', 'Keep it linked')}
          </Button>
          <Button autoFocus disabled={busy} onClick={() => void saveCopy()}>
            {busy
              ? t('ed.linkPaste.copying', 'Copying…')
              : t('ed.linkPaste.saveACopy', 'Save a copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
