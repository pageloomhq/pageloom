// Builders for the template schema. Each object schema is checked against its TypeScript type at
// compile time: a missing, extra, wrongly optional or wrongly typed property fails `typecheck`.

import { type TSchema, type TUnsafe, Type } from '@sinclair/typebox';
import { PATTERNS } from './patterns';

// Schemas are real TypeBox schemas, typed as `TUnsafe<T>`: TypeScript cannot expand TypeBox's own
// static types through the recursive block types.
export type Node<T> = TUnsafe<T>;
type TypeOf<S> = S extends Node<infer T> ? T : never;

const node = <T>(schema: TSchema) => schema as Node<T>;

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T];
type OptionalKeys<T> = Exclude<keyof T, RequiredKeys<T>>;

type Matches<P, T, K extends keyof T> = {
  [X in K]-?: X extends keyof P
    ? Same<TypeOf<P[X]>, Exclude<T[X], undefined>> extends true
      ? Node<unknown>
      : { typeMismatch: X }
    : Node<unknown>;
} & { [X in Exclude<keyof P, K>]: never };

/** Keys starting with `x-` are allowed on every model object. */
export const EXTENSION_PATTERN = '^x-';

/** An object of type `T`: no unknown properties except the `x-` namespace. */
export function object<T extends object>() {
  return <R extends Record<string, Node<unknown>>, O extends Record<string, Node<unknown>>>(
    required: R & Matches<R, T, RequiredKeys<T>>,
    optional: O & Matches<O, T, OptionalKeys<T>>,
  ): Node<T> => {
    const properties: Record<string, TSchema> = { ...(required as R) };
    for (const [key, schema] of Object.entries(optional as O)) {
      properties[key] = Type.Optional(schema);
    }
    return node<T>(
      Type.Object(properties, {
        patternProperties: { [EXTENSION_PATTERN]: {} },
        additionalProperties: false,
      }),
    );
  };
}

/** A reference to a shared definition in `$defs`. */
export const ref = <T>(name: string): Node<T> => Type.Unsafe<T>({ $ref: `#/$defs/${name}` });

export const union = <V extends Node<unknown>[]>(...members: V) =>
  node<TypeOf<V[number]>>(Type.Union(members));

export const literal = <const V extends string | number>(value: V) => node<V>(Type.Literal(value));

export const oneOfStrings = <const V extends readonly string[]>(...values: V) =>
  Type.Unsafe<V[number]>({ type: 'string', enum: [...values] });

export const oneOfIntegers = <const V extends readonly number[]>(...values: V) =>
  Type.Unsafe<V[number]>({ type: 'integer', enum: [...values] });

export const record = <T>(value: Node<T>) =>
  Type.Unsafe<Record<string, T>>({ type: 'object', additionalProperties: value });

/** A string with a pattern. Every pattern needs a checker in `patterns.ts`. */
export const patterned = <T extends string = string>(pattern: string) =>
  Type.Unsafe<T>({ type: 'string', pattern });

export const list = <T>(items: Node<T>) => node<T[]>(Type.Array(items));

export const integer = (minimum: number, maximum?: number) =>
  node<number>(Type.Integer(maximum === undefined ? { minimum } : { minimum, maximum }));

export const nil = node<null>(Type.Null());
export const string = node<string>(Type.String());
export const nonEmpty = node<string>(Type.String({ minLength: 1 }));
/** A short name chosen by the author, such as a redaction label (adr/0216). */
export const label = node<string>(patterned(PATTERNS.label));
export const boolean = node<boolean>(Type.Boolean());
export const number = node<number>(Type.Number());
export const nonNegative = node<number>(Type.Number({ minimum: 0 }));

// Lengths in points. `x-unit` tells the canonical serializer to round them to 0.01 pt.
const points = (options: object) => node<number>(Type.Number({ ...options, 'x-unit': 'pt' }));
export const pt = points({ minimum: 0 });
export const signedPt = points({});
export const positivePt = points({ exclusiveMinimum: 0 });

/** The canonical serializer omits a property equal to its default. */
export const withDefault = <T>(schema: Node<T>, value: NoInfer<T>): Node<T> => ({
  ...schema,
  default: value,
});

export const positive = node<number>(Type.Number({ exclusiveMinimum: 0 }));
export const ratio = node<number>(Type.Number({ minimum: 0, maximum: 1 }));
export const count = integer(1);
