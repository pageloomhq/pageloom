// Template bundles (adr/0192): one zip with `manifest.json`, `template.json`, the pictures and PDFs
// the template names (`assets/<sha256>`) and its own fonts (`fonts/<sha256>`), so a template moves
// to another workspace or a self-hosted install whole. Reading checks every size before inflating
// (zip bombs), every name and every checksum.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export const BUNDLE_FORMAT = 'pageloom-bundle';
export const BUNDLE_VERSION = 1;

/** Files a bundle may hold, and bytes one file and all files may inflate to. */
const MOST_FILES = 400;
const MOST_FILE = 30 * 1024 * 1024;
const MOST_TOTAL = 100 * 1024 * 1024;

export interface BundleAsset {
  /** The asset's ID in the template it came from. */
  id: string;
  name: string;
  sha256: string;
}

export interface BundleFont {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  sha256: string;
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  name: string;
  /** The published version it holds, or null for the draft. */
  templateVersion: number | null;
  assets: BundleAsset[];
  fonts: BundleFont[];
}

export interface Bundle {
  manifest: BundleManifest;
  template: Record<string, unknown>;
  /** File bytes by SHA-256. */
  files: Map<string, Uint8Array>;
}

export class BundleError extends Error {
  override name = 'BundleError';
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const sha256 = (bytes: Uint8Array) =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

/** A fixed time so the same template gives the same zip bytes. */
const MTIME = new Date('2026-01-01T00:00:00Z');

export function packBundle(bundle: Bundle): Uint8Array {
  const json = (value: unknown) => strToU8(`${JSON.stringify(value, null, 2)}\n`);
  const entries: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {
    'manifest.json': [json(bundle.manifest), { level: 6, mtime: MTIME }],
    'template.json': [json(bundle.template), { level: 6, mtime: MTIME }],
  };
  for (const item of bundle.manifest.assets) {
    const data = bundle.files.get(item.sha256);
    if (data) entries[`assets/${item.sha256}`] = [data, { level: 6, mtime: MTIME }];
  }
  for (const item of bundle.manifest.fonts) {
    const data = bundle.files.get(item.sha256);
    if (data) entries[`fonts/${item.sha256}`] = [data, { level: 6, mtime: MTIME }];
  }
  return zipSync(entries);
}

const HEX = /^[0-9a-f]{64}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown, most: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= most;

function manifestOf(value: unknown): BundleManifest {
  const bad = (what: string): never => {
    throw new BundleError('bundle.invalid', `manifest.json: ${what}.`);
  };
  if (!isRecord(value)) return bad('not an object');
  if (value.format !== BUNDLE_FORMAT) return bad(`format must be "${BUNDLE_FORMAT}"`);
  if (value.version !== BUNDLE_VERSION) {
    throw new BundleError(
      'bundle.version',
      `This bundle is version ${String(value.version)}; this install reads version ${BUNDLE_VERSION}.`,
    );
  }
  if (!isText(value.name, 200)) return bad('name must be text');
  const templateVersion = value.templateVersion ?? null;
  if (templateVersion !== null && !Number.isInteger(templateVersion)) bad('bad templateVersion');
  if (!Array.isArray(value.assets) || !Array.isArray(value.fonts)) bad('assets and fonts lists');
  const assets = (value.assets as unknown[]).map((item) => {
    if (!isRecord(item) || !isText(item.id, 100) || !isText(item.name, 200)) bad('bad asset');
    const one = item as Record<string, string>;
    if (!HEX.test(one.sha256 ?? '')) bad('bad asset sha256');
    return { id: one.id, name: one.name, sha256: one.sha256 } as BundleAsset;
  });
  const fonts = (value.fonts as unknown[]).map((item) => {
    if (!isRecord(item) || !isText(item.family, 200)) return bad('bad font');
    if (!HEX.test(String(item.sha256))) bad('bad font sha256');
    const weight = Number(item.weight);
    if (!Number.isInteger(weight) || weight < 1 || weight > 1000) bad('bad font weight');
    return {
      family: item.family,
      weight,
      style: item.style === 'italic' ? 'italic' : 'normal',
      sha256: String(item.sha256),
    } as BundleFont;
  });
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    name: value.name,
    templateVersion: templateVersion as number | null,
    assets,
    fonts,
  };
}

/** Reads and checks a bundle; throws BundleError with a code and a message. */
export function unpackBundle(bytes: Uint8Array): Bundle {
  let total = 0;
  let count = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        count += 1;
        total += file.originalSize;
        if (count > MOST_FILES || file.originalSize > MOST_FILE || total > MOST_TOTAL) {
          throw new BundleError('bundle.too_large', 'The bundle is too large once unpacked.');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof BundleError) throw error;
    throw new BundleError('bundle.invalid', 'The bundle is not a zip file.');
  }
  const json = (name: string): unknown => {
    const data = files[name];
    if (!data) throw new BundleError('bundle.invalid', `The bundle has no ${name}.`);
    try {
      return JSON.parse(strFromU8(data));
    } catch {
      throw new BundleError('bundle.invalid', `${name} is not JSON.`);
    }
  };
  const manifest = manifestOf(json('manifest.json'));
  const template = json('template.json');
  if (!isRecord(template)) throw new BundleError('bundle.invalid', 'template.json: not an object.');
  const out = new Map<string, Uint8Array>();
  const take = (folder: string, hash: string) => {
    const data = files[`${folder}/${hash}`];
    if (!data) throw new BundleError('bundle.missing_file', `The bundle has no ${folder}/${hash}.`);
    if (sha256(data) !== hash) {
      throw new BundleError('bundle.checksum', `${folder}/${hash} does not match its checksum.`);
    }
    out.set(hash, data);
  };
  for (const item of manifest.assets) take('assets', item.sha256);
  for (const item of manifest.fonts) take('fonts', item.sha256);
  return { manifest, template, files: out };
}
