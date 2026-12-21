import { defineChannel, errors, t } from 'temenos';

/**
 * What the sockets editing one template hear (adr/0196): Yjs document updates and awareness
 * (who is here, what they selected), base64, from another socket in the room. The server relays;
 * it never reads them. The draft is still saved through `PUT .../draft`, by one of the editors.
 */
export const liveFrames = defineChannel(
  'live-frame',
  t.Object({
    kind: t.Union([t.Literal('update'), t.Literal('awareness'), t.Literal('hello')]),
    data: t.String(),
    from: t.String(),
  }),
);

/** One frame a socket sends; at most 512 KiB of base64. */
export const LiveFrame = t.Object({
  kind: t.Union([t.Literal('update'), t.Literal('awareness'), t.Literal('hello')]),
  data: t.String({ maxLength: 512 * 1024 }),
});

export const LiveError = errors({
  LIVE_READ_ONLY: [
    403,
    'Viewers follow the draft live but cannot change it; suggest a change instead.',
  ],
});
