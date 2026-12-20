// Reading and changing a record by data path (`items[2].qty`), for the form-fill page (adr/0163).
// Changes are copies; an optional field left empty is taken out, so the check sees it as not given.
import type { JsonObject, JsonValue } from '@pageloom/core';

export type Segment = string | number;

/** `items[2].qty` as `['items', 2, 'qty']`. */
export function segmentsOf(path: string): Segment[] {
  const out: Segment[] = [];
  for (const part of path.split('.')) {
    if (!part) continue;
    const [name = '', ...indexes] = part.split('[');
    if (name) out.push(name);
    for (const index of indexes) out.push(Number(index.replace(']', '')));
  }
  return out;
}

export function getAt(data: JsonValue | undefined, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = data;
  for (const segment of segmentsOf(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, JsonValue>)[segment as never];
  }
  return current;
}

/** A copy with the value at `path` set; `undefined` takes an object's key out. */
export function setAt(data: JsonValue, path: string, value: JsonValue | undefined): JsonValue {
  const go = (current: JsonValue | undefined, rest: Segment[]): JsonValue | undefined => {
    const [segment, ...more] = rest;
    if (segment === undefined) return value;
    if (typeof segment === 'number') {
      const list = Array.isArray(current) ? [...current] : [];
      const next = go(list[segment], more);
      if (next !== undefined) list[segment] = next;
      return list;
    }
    const object: JsonObject =
      current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
    const next = go(object[segment], more);
    if (next === undefined) delete object[segment];
    else object[segment] = next;
    return object;
  };
  return go(data, segmentsOf(path)) ?? {};
}

/** A copy with a list's item taken out. */
export function removeAt(data: JsonValue, path: string, index: number): JsonValue {
  const list = getAt(data, path);
  if (!Array.isArray(list)) return data;
  return setAt(
    data,
    path,
    list.filter((_, i) => i !== index),
  );
}

/** A copy with an item added at the end of a list (made if missing). */
export function appendAt(data: JsonValue, path: string, item: JsonValue): JsonValue {
  const list = getAt(data, path);
  return setAt(data, path, [...(Array.isArray(list) ? list : []), item]);
}
