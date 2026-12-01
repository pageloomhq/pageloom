// The fonts of assets/fonts, as its manifest describes them. Portable: the bytes are passed in.
import manifest from '../assets/fonts/manifest.json';
import type { MemoryFont } from '../packages/engine/src/index';

export interface FontEntry extends Omit<MemoryFont, 'id' | 'data'> {
  file: string;
  release: string;
  source: string;
  license: string;
  sha256: string;
}

export const MANIFEST = manifest as FontEntry[];

/** The faces of the given files, with each file's name as its ID. */
export function faces(files: readonly { file: string; data: Uint8Array }[]): MemoryFont[] {
  return files.map(({ file, data }) => {
    const entry = MANIFEST.find((candidate) => candidate.file === file);
    if (!entry) throw new Error(`no font ${file} in the manifest`);
    const { family, weight, style, scripts, langs } = entry;
    return { id: file, family, weight, style, scripts, ...(langs && { langs }), data };
  });
}
