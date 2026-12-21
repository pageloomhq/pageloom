// Template bundles (adr/0192): a template with the pictures, PDFs and fonts it uses, as one zip.
// Importing one is the imports module's `bundle` format.
import type { Static } from 'temenos';
import { type BundleAsset, type BundleFont, packBundle, sha256 } from '../../common/bundle';
import { ownFontFamilies } from '../../common/prepare';
import { assetIdsOf, assetsService } from '../assets/assets.service';
import { fontsService } from '../fonts/fonts.service';
import { templatesService } from '../templates/templates.service';
import type { BundleQuery } from './bundles.schema';

/** Letters, digits, spaces, `-` and `_` of a name, for the file name. */
const fileName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .slice(0, 80) || 'template';

export const bundlesService = {
  async export(templateId: string, query: Static<typeof BundleQuery>): Promise<Response> {
    const { zip, name } = await this.pack(templateId, query.version);
    const suffix = query.version === undefined ? 'draft' : `v${query.version}`;
    return new Response(zip, {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${fileName(name)}-${suffix}.pageloom.zip"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  },

  /** A template's draft, or one published version, as a bundle with its files. */
  async pack(templateId: string, version?: number): Promise<{ zip: Uint8Array; name: string }> {
    const query = { version };
    const detail = await templatesService.get(templateId);
    const template = (
      query.version === undefined
        ? detail.draft
        : (await templatesService.version(templateId, query.version)).template
    ) as Record<string, unknown>;
    const files = new Map<string, Uint8Array>();
    const assets: BundleAsset[] = [];
    for (const id of assetIdsOf(template)) {
      const file = await assetsService.originalOf(id);
      const hash = sha256(file.data);
      files.set(hash, file.data);
      assets.push({ id, name: file.name, sha256: hash });
    }
    const fonts: BundleFont[] = [];
    for (const face of await fontsService.facesOf(ownFontFamilies(template))) {
      const hash = sha256(face.data);
      files.set(hash, face.data);
      fonts.push({ family: face.family, weight: face.weight, style: face.style, sha256: hash });
    }
    fonts.sort((a, b) =>
      a.family === b.family
        ? a.weight - b.weight || a.style.localeCompare(b.style)
        : a.family < b.family
          ? -1
          : 1,
    );
    const zip = packBundle({
      manifest: {
        format: 'pageloom-bundle',
        version: 1,
        name: detail.name,
        templateVersion: query.version ?? null,
        assets,
        fonts,
      },
      template,
      files,
    });
    return { zip, name: detail.name };
  },
};
