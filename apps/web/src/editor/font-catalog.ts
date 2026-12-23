// The fonts the editor offers (docs/design/fonts.md, "Font picker"): built-in families and the
// workspace's My fonts, with the faces the engine worker loads on first use, and the recent list.
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { BODY_FAMILY, BUILTIN_FAMILIES, MONO_FAMILY } from '../engine/fonts';
import type { CatalogFace } from '../engine/protocol';
import { getEngine } from '../engine/shared';
import { blobUrlOf, embedded, type FontFamilyInfo, fonts } from '../lib/api';
import { listWorkspaceFaces } from './echo-font';

export interface MenuFamily {
  family: string;
  builtin: boolean;
  /** Faces as weight and style, for the dialog's rows. */
  faces: { weight: number; style: 'normal' | 'italic' }[];
  /** A file to draw the name in, if there is one. */
  previewUrl?: string;
}

const BUILTIN: MenuFamily[] = BUILTIN_FAMILIES.map((family) => ({
  family,
  builtin: true,
  faces: [
    { weight: 400, style: 'normal' },
    { weight: 700, style: 'normal' },
  ],
  ...(family === BODY_FAMILY && { previewUrl: '/fonts/NotoSans-Regular.ttf' }),
  ...(family === MONO_FAMILY && { previewUrl: '/fonts/JetBrainsMono-Regular.ttf' }),
}));

/** The faces of the workspace's fonts, for the engine worker. */
export function catalogOf(workspaceId: string, families: FontFamilyInfo[]): CatalogFace[] {
  return families.flatMap((family) =>
    family.faces.map((face) => ({
      id: `ws:${face.id}`,
      family: family.family,
      weight: face.weight,
      style: face.style,
      url: fonts.contentUrl(workspaceId, face.id),
    })),
  );
}

/** The regular face, else the first: what a name is drawn in. */
const previewFace = (family: FontFamilyInfo) =>
  family.faces.find((face) => face.weight === 400 && face.style === 'normal') ?? family.faces[0];

/** Built-in families and My fonts, A to Z; the worker learns the workspace's faces. */
export function useFontFamilies(workspaceId: string) {
  const query = useQuery({
    queryKey: ['fonts', workspaceId],
    queryFn: () => fonts.list(workspaceId),
    staleTime: 60_000,
  });
  const data = query.data;
  useEffect(() => {
    if (!data) return;
    const faces = catalogOf(workspaceId, data.families);
    getEngine().setFonts(faces);
    listWorkspaceFaces(faces);
  }, [data, workspaceId]);
  const own: MenuFamily[] = (data?.families ?? []).map((family) => {
    const face = previewFace(family);
    return {
      family: family.family,
      builtin: false,
      faces: family.faces.map(({ weight, style }) => ({ weight, style })),
      ...(face && { previewUrl: fonts.contentUrl(workspaceId, face.id) }),
    };
  });
  const families = [...BUILTIN, ...own.filter((f) => !BUILTIN_FAMILIES.includes(f.family))].sort(
    (a, b) => a.family.localeCompare(b.family),
  );
  const known = new Map(families.map((family) => [family.family, family]));
  // Brand fonts (adr/0160) the workspace still has, in the order the admin chose.
  const brandNames = data?.brand ?? [];
  const brand = brandNames.flatMap((name) => known.get(name) ?? []);
  return { families, brand, brandNames, workspace: data?.families ?? [], query };
}

/** "Regular only", "Bold", "Bold, italic" (fonts.md, More fonts dialog). */
export function styleSummary(faces: readonly { weight: number; style: string }[]): string {
  const bold = faces.some((face) => face.weight >= 600);
  const italic = faces.some((face) => face.style === 'italic');
  if (!bold && !italic) return 'Regular only';
  return [bold && 'Bold', italic && (bold ? 'italic' : 'Italic')].filter(Boolean).join(', ');
}

/** `400`, `700italic`: the API's name for a face. */
export const styleKey = (face: { weight: number; style: string }) =>
  `${face.weight}${face.style === 'italic' ? 'italic' : ''}`;

/** "Bold italic", "Light", "Regular": a face as people name it. */
export function faceName(face: { weight: number; style: string }): string {
  const names: Record<number, string> = {
    100: 'Thin',
    200: 'Extra light',
    300: 'Light',
    400: 'Regular',
    500: 'Medium',
    600: 'Semibold',
    700: 'Bold',
    800: 'Extra bold',
    900: 'Black',
  };
  const weight = names[face.weight] ?? String(face.weight);
  if (face.style !== 'italic') return weight;
  return face.weight === 400 ? 'Italic' : `${weight} italic`;
}

/** Faces of a Google Fonts family, from `400`, `700italic` and the like. */
export function libraryFaces(styles: readonly string[]) {
  return styles.map((style) => ({
    weight: Number.parseInt(style, 10) || 400,
    style: style.endsWith('italic') ? 'italic' : 'normal',
  }));
}

const RECENT_KEY = 'pageloom:recent-fonts';
const RECENT = 4;

export function recentFonts(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, RECENT) : [];
  } catch {
    return [];
  }
}

export function rememberFont(family: string) {
  const next = [family, ...recentFonts().filter((f) => f !== family)].slice(0, RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private windows may refuse storage; the menu then has no recent list.
  }
}

const previews = new Set<string>();
/** Loads a family's face into the page, so its name can be drawn in it; the CSS name is returned. */
export function previewFamily(family: MenuFamily): string | undefined {
  const url = family.previewUrl;
  if (!url || typeof FontFace === 'undefined') return undefined;
  const name = `pl-preview-${family.family}`;
  if (!previews.has(name)) {
    previews.add(name);
    // Embedded, the workspace's fonts need the embed token, which a CSS url() cannot send.
    const source = embedded() && url.startsWith('/v1/') ? blobUrlOf(url) : Promise.resolve(url);
    void source
      .then((href) => new FontFace(name, `url(${JSON.stringify(href)})`).load())
      .then(
        (loaded) => document.fonts.add(loaded),
        () => {},
      );
  }
  return name;
}
