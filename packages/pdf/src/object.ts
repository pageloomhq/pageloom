import { zlibSync } from 'fflate';

/** The entries of a dictionary object, with its stream data if it is a stream. */
export interface ObjectBody {
  dict: string;
  stream?: Uint8Array;
  /** Set where the stream is already compressed so, and is written as it is. */
  filter?: 'DCTDecode' | 'FlateDecode' | 'none';
}

const encoder = new TextEncoder();

/** A stream compressed as the writer compresses it. */
export const compressed = (stream: Uint8Array): Uint8Array => zlibSync(stream, { level: 6 });

export function encodeObject(id: number, { dict, stream, filter }: ObjectBody): Uint8Array[] {
  if (!stream) return [encoder.encode(`${id} 0 obj\n<< ${dict} >>\nendobj\n`)];
  // Copied, as the sink may take over what it is given. `slice` would not copy a Node `Buffer`.
  const data = filter ? new Uint8Array(stream) : compressed(stream);
  // A stream that is to stay readable as it is has no filter.
  const how =
    filter === 'none'
      ? `/Length ${data.length}`
      : `/Filter /${filter ?? 'FlateDecode'} /Length ${data.length}`;
  const entries = [dict, how].filter(Boolean).join(' ');
  return [
    encoder.encode(`${id} 0 obj\n<< ${entries} >>\nstream\n`),
    data,
    encoder.encode('\nendstream\nendobj\n'),
  ];
}
