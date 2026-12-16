// Renders documents with the built-in plugins, for their tests.
import { type Block, build, type JsonValue, type Style } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import { createMemoryResources, type LaidOutDocument, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';

const assets = `${import.meta.dir}/../../../assets/fonts`;
const FILES = [
  ['latin', 'Noto Sans', 'NotoSans-Regular.ttf', 'Latn'],
  ['devanagari', 'Noto Sans Devanagari', 'NotoSansDevanagari-Regular.ttf', 'Deva'],
  ['arabic', 'Noto Sans Arabic', 'NotoSansArabic-Regular.ttf', 'Arab'],
  ['math', 'Noto Sans Math', 'NotoSansMath-Regular.ttf', 'Zmth'],
] as const;

export const resources = await createMemoryResources(
  await Promise.all(
    FILES.map(async ([id, family, file, script]) => ({
      id,
      family,
      weight: 400,
      style: 'normal' as const,
      scripts: [script],
      data: await Bun.file(`${assets}/${file}`).bytes(),
    })),
  ),
);

/** A page with room for `height` points of content, 200 points wide. */
export function render(
  body: Block[],
  data: JsonValue = {},
  height = 600,
  settings: Parameters<typeof build.section>[1] = {},
  computed?: Record<string, string>,
  components?: Record<string, Block[]>,
  styles?: Record<string, Style>,
  profile?: string,
) {
  const page = {
    size: { width: 220, height: height + 20 },
    margins: { top: 10, right: 10, bottom: 10, left: 10 },
  };
  const template = build.template([build.section(body, { ...settings, page })], {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    ...(computed && { computed }),
    ...(components && { components }),
    ...(styles && { styles }),
  });
  return layoutDocument(template, data, {
    plugins: builtinPlugins,
    resources,
    ...(profile && { profile }),
  });
}

export const runsOf = ({ displayLists }: LaidOutDocument, page = 0): GlyphRun[] =>
  displayLists[page]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : [])) ?? [];
