// Live co-editing (build item 5.9, adr/0196): the draft is a Yjs document shared through the
// template's room on the API, which only relays frames. Local changes go into the document; remote
// ones come out of it into the editor. One editor at a time saves the draft (the lowest client ID
// among those who may), and shares the revision it saved so the next one starts from it.
import type { TemplateDocument } from '@pageloom/core';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  hasTemplate,
  readTemplate,
  revisionOf,
  seedTemplate,
  setRevision,
  writeTemplate,
} from './live-doc';
import { useLivePeople } from './live-people';
import { useEditor } from './store';

type Kind = 'update' | 'awareness' | 'hello';
interface Frame {
  event?: string;
  data?: { kind?: Kind; data?: string; from?: string; userId?: string; online?: boolean };
  joined?: boolean;
  readOnly?: boolean;
  error?: { code: string };
}

/** How long a newcomer waits for the room's copy before putting in its own. */
const WAIT_FOR_PEERS = 700;
const COLORS = ['#2563eb', '#db2777', '#16a34a', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04'];

const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000)
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export interface LiveOptions {
  workspaceId: string;
  templateId: string;
  me: { id: string; name: string };
  /** Viewers follow along; their own changes stay suggestions. */
  canEdit: boolean;
}

export function startLive(options: LiveOptions): () => void {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  const color = COLORS[doc.clientID % COLORS.length] as string;
  awareness.setLocalState({
    user: { id: options.me.id, name: options.me.name, color },
    canSave: options.canEdit,
  });
  let socket: WebSocket | null = null;
  let stopped = false;
  let retry = 500;
  let seedTimer: ReturnType<typeof setTimeout> | undefined;
  /** The template the document and the editor last agreed on. */
  let shared: TemplateDocument | null = null;

  const send = (kind: Kind, bytes: Uint8Array) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ kind, data: toBase64(bytes) }));
  };

  // Local document changes go to the room.
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') send('update', update);
  });
  type Changed = { added: number[]; updated: number[]; removed: number[] };
  awareness.on('update', ({ added, updated, removed }: Changed, origin: unknown) => {
    if (origin === 'local')
      send('awareness', encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]));
    showPeople();
  });

  function showPeople() {
    const people = [...awareness.getStates().entries()]
      .filter(([, state]) => state.user)
      .map(([key, state]) => ({
        key,
        name: state.user.name as string,
        color: state.user.color as string,
        self: key === doc.clientID,
      }));
    useLivePeople.setState({ people });
    // The lowest client ID among those who may save does the saving.
    const savers = [...awareness.getStates().entries()]
      .filter(([, state]) => state.canSave)
      .map(([key]) => key);
    useEditor.getState().setSaveHere(options.canEdit && Math.min(...savers) === doc.clientID);
  }

  // Remote document changes go to the editor.
  doc.on('afterTransaction', (transaction: Y.Transaction) => {
    if (transaction.origin === 'local' || !hasTemplate(doc)) return;
    const editor = useEditor.getState();
    if (editor.revision < revisionOf(doc)) editor.followSaved(revisionOf(doc));
    if (transaction.origin === 'seed' || editor.suggesting) return;
    const next = readTemplate(doc);
    if (!next || JSON.stringify(next) === JSON.stringify(editor.template)) return;
    shared = next;
    editor.applyRemote(next);
  });

  // Editor changes go into the document.
  const unsubscribe = useEditor.subscribe((state, before) => {
    if (!hasTemplate(doc)) return;
    if (
      state.template &&
      state.template !== before.template &&
      state.template !== shared &&
      !state.suggesting &&
      options.canEdit
    ) {
      shared = state.template;
      writeTemplate(doc, state.template);
    }
    if (state.revision !== before.revision && state.saveHere)
      doc.transact(() => setRevision(doc, state.revision), 'local');
  });

  function seed() {
    if (hasTemplate(doc)) return;
    const { template, revision } = useEditor.getState();
    if (!template) return;
    seedTemplate(doc, template, revision);
    shared = template;
    // The seed is sent too: a peer who seeded the same draft keeps one copy.
    send('update', Y.encodeStateAsUpdate(doc));
  }

  function onFrame(frame: Frame) {
    if (frame.joined !== undefined) {
      // Ask the room for what it has, and say who we are.
      send('hello', Y.encodeStateVector(doc));
      send('awareness', encodeAwarenessUpdate(awareness, [doc.clientID]));
      if (hasTemplate(doc)) send('update', Y.encodeStateAsUpdate(doc));
      else seedTimer = setTimeout(seed, WAIT_FOR_PEERS);
      return;
    }
    if (frame.event === 'presence' && frame.data?.online === false) {
      const gone = [...awareness.getStates().entries()]
        .filter(([, s]) => s.user?.id === frame.data?.userId)
        .map(([key]) => key);
      removeAwarenessStates(awareness, gone, 'remote');
      return;
    }
    if (frame.event !== 'live-frame' || !frame.data?.data) return;
    const bytes = fromBase64(frame.data.data);
    if (frame.data.kind === 'update') Y.applyUpdate(doc, bytes, 'remote');
    else if (frame.data.kind === 'awareness') applyAwarenessUpdate(awareness, bytes, 'remote');
    else if (frame.data.kind === 'hello') {
      // A newcomer: send what it lacks, and who is here.
      if (hasTemplate(doc)) send('update', Y.encodeStateAsUpdate(doc, bytes));
      send('awareness', encodeAwarenessUpdate(awareness, [...awareness.getStates().keys()]));
    }
  }

  function connect() {
    if (stopped) return;
    const url = `${window.location.origin.replace(/^http/, 'ws')}/v1/workspaces/${options.workspaceId}/templates/${options.templateId}/live`;
    socket = new WebSocket(url);
    socket.onopen = () => {
      retry = 500;
      useLivePeople.setState({ connected: true });
    };
    socket.onmessage = (event) => {
      try {
        onFrame(JSON.parse(String(event.data)) as Frame);
      } catch {
        // A frame we cannot read is skipped; the next hello brings the document back in step.
      }
    };
    socket.onclose = () => {
      useLivePeople.setState({ connected: false });
      clearTimeout(seedTimer);
      if (stopped) return;
      // Alone until back: this tab saves its own changes meanwhile.
      useEditor.getState().setSaveHere(options.canEdit);
      setTimeout(connect, retry);
      retry = Math.min(retry * 2, 10_000);
    };
  }
  connect();

  return () => {
    stopped = true;
    clearTimeout(seedTimer);
    unsubscribe();
    socket?.close();
    awareness.destroy();
    doc.destroy();
    useLivePeople.setState({ people: [], connected: false });
    useEditor.getState().setSaveHere(true);
  };
}
