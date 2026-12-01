// Small building blocks for the binary form. Each codec writes and reads one shape, and both
// directions check the same limits, so nothing is written that would not be read back.
import { DisplayListError } from './error';

export interface Codec<T> {
  /** Fewest bytes a value takes: bounds a list's length before anything is allocated. */
  min: number;
  write(out: Writer, value: T): void;
  read(from: Reader): T;
}

export class Writer {
  private bytes = new Uint8Array(1024);
  private view = new DataView(this.bytes.buffer);
  private length = 0;

  private take(count: number): number {
    const at = this.length;
    if (at + count > this.bytes.length) {
      const grown = new Uint8Array(Math.max(this.bytes.length * 2, at + count));
      grown.set(this.bytes);
      this.bytes = grown;
      this.view = new DataView(grown.buffer);
    }
    this.length += count;
    return at;
  }

  // The position is taken first, because taking it may replace the view.
  u8(value: number): void {
    const at = this.take(1);
    this.view.setUint8(at, value);
  }
  u16(value: number): void {
    const at = this.take(2);
    this.view.setUint16(at, value, true);
  }
  u32(value: number): void {
    const at = this.take(4);
    this.view.setUint32(at, value, true);
  }
  f32(value: number): void {
    const at = this.take(4);
    this.view.setFloat32(at, value, true);
  }
  f64(value: number): void {
    const at = this.take(8);
    this.view.setFloat64(at, value, true);
  }
  raw(data: Uint8Array): void {
    const at = this.take(data.length);
    this.bytes.set(data, at);
  }
  result(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

export class Reader {
  private readonly view: DataView;
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.at;
  }

  private take(count: number): number {
    if (count > this.remaining) throw new DisplayListError('the data ends too soon');
    const at = this.at;
    this.at += count;
    return at;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }
  u16(): number {
    return this.view.getUint16(this.take(2), true);
  }
  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }
  f32(): number {
    return this.view.getFloat32(this.take(4), true);
  }
  f64(): number {
    return this.view.getFloat64(this.take(8), true);
  }
  raw(count: number): Uint8Array {
    const at = this.take(count);
    return this.bytes.subarray(at, at + count);
  }
  /** A list length that the rest of the data can hold. */
  count(min: number): number {
    const count = this.u32();
    if (count * min > this.remaining) throw new DisplayListError('the data ends too soon');
    return count;
  }
}

export function check(valid: boolean, message: string): void {
  if (!valid) throw new DisplayListError(message);
}

const present = (value: unknown) => value !== undefined && value !== null;

/** A finite number within the bounds. */
export function number(min = -Number.MAX_VALUE, max = Number.MAX_VALUE): Codec<number> {
  const checked = (value: number) => {
    check(
      typeof value === 'number' && value >= min && value <= max,
      `number out of range: ${value}`,
    );
    return value;
  };
  return {
    min: 8,
    write: (out, value) => out.f64(checked(value)),
    read: (from) => checked(from.f64()),
  };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// UTF-8 has no form for half of a surrogate pair, which would come back as another character.
function wellFormed(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0xd800 && code <= 0xdfff) return false;
  }
  return true;
}

export const string: Codec<string> = {
  min: 4,
  write(out, value) {
    check(typeof value === 'string' && wellFormed(value), 'text is not well formed');
    const bytes = encoder.encode(value);
    out.u32(bytes.length);
    out.raw(bytes);
  },
  read(from) {
    const bytes = from.raw(from.count(1));
    try {
      return decoder.decode(bytes);
    } catch (cause) {
      throw new DisplayListError('text is not valid UTF-8', { cause });
    }
  },
};

/** One of a fixed list of words, stored as its place in the list. */
export function oneOf<T extends string>(values: readonly T[]): Codec<T> {
  return {
    min: 1,
    write(out, value) {
      const index = values.indexOf(value);
      check(index >= 0, `unknown value: ${value}`);
      out.u8(index);
    },
    read(from) {
      const value = values[from.u8()];
      if (value === undefined) throw new DisplayListError('unknown value');
      return value;
    },
  };
}

export function list<T>(item: Codec<T>): Codec<T[]> {
  return {
    min: 4,
    write(out, values) {
      check(Array.isArray(values), 'expected a list');
      out.u32(values.length);
      for (const value of values) item.write(out, value);
    },
    read(from) {
      return Array.from({ length: from.count(item.min) }, () => item.read(from));
    },
  };
}

export function tuple<T extends unknown[]>(...items: { [K in keyof T]: Codec<T[K]> }): Codec<T> {
  const codecs = items as Codec<unknown>[];
  return {
    min: codecs.reduce((sum, codec) => sum + codec.min, 0),
    write(out, values) {
      check(
        Array.isArray(values) && values.length === codecs.length,
        `expected ${codecs.length} values`,
      );
      for (const [i, codec] of codecs.entries()) codec.write(out, values[i]);
    },
    read: (from) => codecs.map((codec) => codec.read(from)) as T,
  };
}

export interface Optional<T> {
  optional: Codec<T>;
}

export const optional = <T>(codec: Codec<T>): Optional<T> => ({ optional: codec });

/** A codec for every property, so a property added to a type cannot be forgotten. */
export type Shape<T> = {
  [K in keyof T]-?: Record<never, never> extends Pick<T, K>
    ? Optional<NonNullable<T[K]>>
    : Codec<T[K]>;
};

/** Properties are written in the order of `shape`; absent optional ones stay absent. */
export function struct<T extends object>(shape: Shape<T>): Codec<T> {
  const fields = Object.entries(shape) as [string, Codec<unknown> | Optional<unknown>][];
  return {
    min: fields.reduce((sum, [, field]) => sum + ('optional' in field ? 1 : field.min), 0),
    write(out, value) {
      check(typeof value === 'object' && value !== null, 'expected an object');
      const record = value as Record<string, unknown>;
      for (const [name, field] of fields) {
        if (!('optional' in field)) {
          field.write(out, record[name]);
        } else if (record[name] === undefined) {
          out.u8(0);
        } else {
          out.u8(1);
          field.optional.write(out, record[name]);
        }
      }
    },
    read(from) {
      const record: Record<string, unknown> = {};
      for (const [name, field] of fields) {
        if (!('optional' in field)) {
          record[name] = field.read(from);
          continue;
        }
        const present = from.u8();
        check(present <= 1, 'invalid presence flag');
        if (present === 1) record[name] = field.optional.read(from);
      }
      return record as T;
    },
  };
}

/**
 * One of several shapes, told apart by `tagOf`. The number stored is the variant's place in
 * `variants`, so any change to the list changes the format.
 */
export function union<T, Tag extends string>(
  tagOf: (value: T) => Tag,
  variants: readonly [Tag, Codec<T>][],
): Codec<T> {
  return {
    min: 1,
    write(out, value) {
      check(present(value), 'a value is missing');
      const tag = tagOf(value);
      const index = variants.findIndex(([name]) => name === tag);
      const variant = variants[index];
      if (!variant) throw new DisplayListError(`unknown kind: ${tag}`);
      out.u8(index);
      variant[1].write(out, value);
    },
    read(from) {
      const variant = variants[from.u8()];
      if (!variant) throw new DisplayListError('unknown kind');
      return variant[1].read(from);
    },
  };
}

/**
 * A struct that is one variant of a union: `key` holds the tag, which is not stored again and is
 * put back when read.
 */
export function variant<T extends object>(
  key: string,
  tag: string,
  shape: Record<string, unknown>,
): Codec<T> {
  const rest = struct<object>(shape as Shape<object>);
  return {
    min: rest.min,
    write: (out, value) => rest.write(out, value),
    read: (from) => ({ [key]: tag, ...rest.read(from) }) as T,
  };
}
