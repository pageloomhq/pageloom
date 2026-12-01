import type { Marks, Run } from '../model/types';

type Options<R extends Run['r']> = Omit<Extract<Run, { r: R }>, 'r'>;

/** A string stands for a text run without marks. */
export type Content = string | readonly (string | Run)[];

export const text = (value: string, marks?: Marks): Run => ({
  r: 'text',
  text: value,
  ...(marks && { marks }),
});

export const field = (path: string, options: Omit<Options<'field'>, 'path'> = {}): Run => ({
  ...options,
  r: 'field',
  path,
});

// The two page runs are one member of `Run`, so neither can be picked out alone.
type PageOptions = Omit<Extract<Run, { r: 'pageNumber' | 'pageCount' }>, 'r'>;

export const pageNumber = (options: PageOptions = {}): Run => ({ ...options, r: 'pageNumber' });

export const pageCount = (options: PageOptions = {}): Run => ({ ...options, r: 'pageCount' });

export const runs = (content: Content): Run[] =>
  (typeof content === 'string' ? [content] : content).map((part) =>
    typeof part === 'string' ? text(part) : part,
  );
