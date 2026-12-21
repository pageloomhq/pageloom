// Live co-editing (5.9, adr/0196): the sockets of one template's room hear each other's frames;
// other templates, other workspaces and viewers' updates do not get through.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';

const base = process.env.BETTER_AUTH_URL as string;

interface Socket {
  next(): Promise<Record<string, unknown>>;
  send(value: unknown): void;
  close(): void;
  closed: Promise<number>;
}

function connect(session: Session, path: string): Promise<Socket> {
  const ws = new WebSocket(`${base.replace('http', 'ws')}${path}`, {
    headers: { cookie: session.cookie, origin: base },
  } as never);
  const queue: Record<string, unknown>[] = [];
  const waiting: ((frame: Record<string, unknown>) => void)[] = [];
  ws.onmessage = (event) => {
    const frame = JSON.parse(String(event.data)) as Record<string, unknown>;
    const take = waiting.shift();
    if (take) take(frame);
    else queue.push(frame);
  };
  const closed = new Promise<number>((resolve) => {
    ws.onclose = (event) => resolve(event.code);
  });
  const socket: Socket = {
    next: () =>
      new Promise((resolve, reject) => {
        const ready = queue.shift();
        if (ready) return resolve(ready);
        const timer = setTimeout(() => reject(new Error('no frame')), 2000);
        waiting.push((frame) => {
          clearTimeout(timer);
          resolve(frame);
        });
      }),
    send: (value) => ws.send(JSON.stringify(value)),
    close: () => ws.close(),
    closed,
  };
  return new Promise((resolve, reject) => {
    ws.onopen = () => resolve(socket);
    ws.onerror = () => reject(new Error('socket failed'));
  });
}

/** The next frame of a kind, skipping presence and the like. */
async function nextOf(socket: Socket, test: (frame: Record<string, unknown>) => boolean) {
  for (;;) {
    const frame = await socket.next();
    if (test(frame)) return frame;
  }
}

const live = (s: Session, templateId: string) =>
  `/v1/workspaces/${s.workspaceId}/templates/${templateId}/live`;

describe.skipIf(!hasDatabase)('live co-editing', () => {
  it('relays frames within one template, refuses viewers updates and strangers', async () => {
    const ann = await signUp('Ann');
    const ben = await signUp('Ben');
    const vic = await signUp('Vic');
    const eve = await signUp('Eve');
    await addMember(ann, ben, 'editor');
    await addMember(ann, vic, 'viewer');
    const make = async (name: string) =>
      (
        await json(
          await ann.call(`/v1/workspaces/${ann.workspaceId}/templates`, { body: { name } }),
        )
      ).id as string;
    const one = await make('Live one');
    const two = await make('Live two');

    const a = await connect(ann, live(ann, one));
    expect(await nextOf(a, (f) => 'joined' in f)).toEqual({ joined: true, readOnly: false });
    const b = await connect({ ...ben, workspaceId: ann.workspaceId }, live(ann, one));
    await nextOf(b, (f) => 'joined' in f);
    const other = await connect(ann, live(ann, two));
    await nextOf(other, (f) => 'joined' in f);

    a.send({ kind: 'update', data: 'AQID' });
    const heard = await nextOf(b, (f) => f.event === 'live-frame');
    expect(heard.data).toEqual({ kind: 'update', data: 'AQID', from: ann.userId });
    await expect(nextOf(other, (f) => f.event === 'live-frame')).rejects.toThrow();

    // A viewer follows along but cannot change the draft.
    const v = await connect({ ...vic, workspaceId: ann.workspaceId }, live(ann, one));
    expect(await nextOf(v, (f) => 'joined' in f)).toEqual({ joined: true, readOnly: true });
    v.send({ kind: 'update', data: 'AQID' });
    expect(await nextOf(v, (f) => 'error' in f)).toMatchObject({
      error: { code: 'LIVE_READ_ONLY' },
    });
    v.send({ kind: 'awareness', data: 'BAU=' });
    expect((await nextOf(a, (f) => f.event === 'live-frame')).data).toMatchObject({
      kind: 'awareness',
    });

    // A member removed while connected changes nothing more.
    const removed = await ann.call('/api/auth/organization/remove-member', {
      body: { memberIdOrEmail: ben.email, organizationId: ann.workspaceId },
    });
    expect(removed.status).toBe(200);
    b.send({ kind: 'update', data: 'AQID' });
    expect(await nextOf(b, (f) => 'error' in f)).toMatchObject({
      error: { code: 'LIVE_READ_ONLY' },
    });

    // Not a member: refused before the socket opens.
    await expect(
      connect({ ...eve, workspaceId: ann.workspaceId }, live(ann, one)),
    ).rejects.toThrow();
    for (const s of [a, b, other, v]) s.close();
  });
});
