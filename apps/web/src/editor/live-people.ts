// Who else has this template open (adr/0196), for the editor's top bar. Filled by editor/live.ts,
// which loads Yjs; this file stays small so the editor does not wait for it.
import { create } from 'zustand';

export interface LivePerson {
  key: number;
  name: string;
  color: string;
  self: boolean;
}

export const useLivePeople = create<{ people: LivePerson[]; connected: boolean }>(() => ({
  people: [],
  connected: false,
}));
