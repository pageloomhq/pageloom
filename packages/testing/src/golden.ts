// Compares rendered pages with approved snapshots in `<root>/<case>/snapshots/page-N.png`.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareRasters } from './compare';
import { decodePng, encodePng, type Raster } from './image';

export type PageStatus = 'ok' | 'changed' | 'missing' | 'extra';

export interface PageResult {
  page: number;
  status: PageStatus;
  /** Differing pixels, for a changed page. */
  differing?: number;
  /** Files written to look at, for a page that is not ok. */
  actual?: string;
  diff?: string;
}

export interface CaseResult {
  name: string;
  passed: boolean;
  pages: PageResult[];
}

export interface GoldenPaths {
  /** Folder of the golden cases. */
  root: string;
  /** Folder for the images of failures. */
  output: string;
}

function checkName(name: string): void {
  if (!name || name.startsWith('.') || name.includes('/') || name.includes('\\')) {
    throw new Error(`invalid golden case name: "${name}"`);
  }
}

const snapshotDir = (root: string, name: string) => join(root, name, 'snapshots');
const fileName = (page: number) => `page-${page}.png`;

/** Page numbers that have a snapshot. */
function approved(dir: string): number[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((file) => Number(file.slice('page-'.length, -'.png'.length)))
    .filter((page) => Number.isInteger(page) && page > 0)
    .sort((a, b) => a - b);
}

/** Any differing pixel fails: the same bytes always rasterize to the same image. */
export function checkCase(name: string, pages: Raster[], paths: GoldenPaths): CaseResult {
  checkName(name);
  if (pages.length === 0) throw new Error(`golden case ${name} has no pages`);
  const dir = snapshotDir(paths.root, name);
  const output = join(paths.output, name);
  // Old failure images would suggest failures that are gone.
  rmSync(output, { recursive: true, force: true });

  const save = (file: string, image: Raster) => {
    mkdirSync(output, { recursive: true });
    const path = join(output, file);
    writeFileSync(path, encodePng(image));
    return path;
  };

  const results: PageResult[] = pages.map((actual, index) => {
    const page = index + 1;
    const snapshot = join(dir, fileName(page));
    const rendered = () => save(`page-${page}.actual.png`, actual);
    if (!existsSync(snapshot)) return { page, status: 'missing', actual: rendered() };
    const { differing, diff } = compareRasters(decodePng(readFileSync(snapshot)), actual);
    if (differing === 0) return { page, status: 'ok' };
    const result: PageResult = { page, status: 'changed', differing, actual: rendered() };
    if (diff) result.diff = save(`page-${page}.diff.png`, diff);
    return result;
  });
  for (const page of approved(dir)) {
    if (page > pages.length) results.push({ page, status: 'extra' });
  }
  return { name, passed: results.every((result) => result.status === 'ok'), pages: results };
}

/** Folders with snapshots that none of `names` would check. */
export function orphanedCases(root: string, names: readonly string[]): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((name) => !names.includes(name) && approved(snapshotDir(root, name)).length > 0)
    .sort();
}

/** Replaces the case's snapshots. Only a person who has looked at the pages should run this. */
export function approveCase(name: string, pages: Raster[], root: string): string[] {
  checkName(name);
  if (pages.length === 0) throw new Error(`golden case ${name} has no pages`);
  const dir = snapshotDir(root, name);
  const images = pages.map(encodePng);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return images.map((image, index) => {
    const path = join(dir, fileName(index + 1));
    writeFileSync(path, image);
    return path;
  });
}
