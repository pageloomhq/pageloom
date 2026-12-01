import { zlibSync } from 'fflate';

/** The entries of a dictionary object, with its stream data if it is a stream. */
export interface ObjectBody {
  dict: string;
  stream?: Uint8Array;
}

const encoder = new TextEncoder();

export function encodeObject(id: number, { dict, stream }: ObjectBody): Uint8Array[] {
  if (!stream) return [encoder.encode(`${id} 0 obj\n<< ${dict} >>\nendobj\n`)];
  const data = zlibSync(stream, { level: 6 });
  const entries = [dict, `/Filter /FlateDecode /Length ${data.length}`].filter(Boolean).join(' ');
  return [
    encoder.encode(`${id} 0 obj\n<< ${entries} >>\nstream\n`),
    data,
    encoder.encode('\nendstream\nendobj\n'),
  ];
}
