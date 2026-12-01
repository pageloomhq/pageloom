// The generated Unicode tables: sorted ranges of code points, each with a number.

export interface Table {
  from: Uint32Array;
  to: Uint32Array;
  value: Uint16Array;
}

/** Each range is its distance from the one before, its length less one and its value, in base 36. */
export function decode(encoded: string): Table {
  const ranges = encoded.split(' ').map((range) => range.split('.').map((n) => parseInt(n, 36)));
  const table = {
    from: new Uint32Array(ranges.length),
    to: new Uint32Array(ranges.length),
    value: new Uint16Array(ranges.length),
  };
  let end = -1;
  for (const [i, [gap = 0, length = 0, value = 0]] of ranges.entries()) {
    table.from[i] = end + 1 + gap;
    end = end + 1 + gap + length;
    table.to[i] = end;
    table.value[i] = value;
  }
  return table;
}

/** The value of the range holding a code point. */
export function find({ from, to, value }: Table, code: number): number | undefined {
  let low = 0;
  let high = from.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (code < (from[middle] as number)) high = middle - 1;
    else if (code > (to[middle] as number)) low = middle + 1;
    else return value[middle];
  }
  return undefined;
}
