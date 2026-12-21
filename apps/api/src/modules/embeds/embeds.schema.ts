import { errors, t } from 'temenos';

/** White-label theme of the embedded editor (adr/0194). Colours are `#rrggbb`. */
export const EmbedTheme = t.Object({
  /** Buttons, links and focus rings. */
  accent: t.Optional(t.String({ pattern: '^#[0-9a-fA-F]{6}$' })),
  /** Text on the accent colour. */
  accentText: t.Optional(t.String({ pattern: '^#[0-9a-fA-F]{6}$' })),
  /** Corner radius of controls, in CSS pixels. */
  radius: t.Optional(t.Integer({ minimum: 0, maximum: 24 })),
  /** `light`, `dark` or `contrast`. */
  mode: t.Optional(t.Union([t.Literal('light'), t.Literal('dark'), t.Literal('contrast')])),
  /** Hides the Pageloom name in the editor. */
  hideBranding: t.Optional(t.Boolean()),
});

export const NewEmbedSession = t.Object({
  templateId: t.String({ minLength: 1, maxLength: 100 }),
  /** The page that frames the editor: `https://host[:port]` (`http://localhost` for development). */
  origin: t.String({ minLength: 8, maxLength: 300 }),
  /** Seconds the token works: 60 to 3,600, 900 by default. Ask for a new one before it ends. */
  ttlSeconds: t.Optional(t.Integer({ minimum: 60, maximum: 3600 })),
  theme: t.Optional(EmbedTheme),
});

export const EmbedSession = t.Object({
  id: t.String(),
  templateId: t.String(),
  origin: t.String(),
  theme: EmbedTheme,
  expiresAt: t.Date(),
  revokedAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

export const CreatedEmbedSession = t.Composite([
  EmbedSession,
  t.Object({
    /** `pl_embed_...`: shown once. Give it to the iframe only, never to a log or a URL query. */
    token: t.String(),
    /** The page to frame; the token goes after `#token=` so it never reaches a server log. */
    url: t.String(),
  }),
]);

export const EmbedParams = t.Object({ workspaceId: t.String(), sessionId: t.String() });

export const EmbedError = errors({
  EMBED_ORIGIN_INVALID: [
    422,
    'origin must be https://host[:port] (or http://localhost[:port]), with no path.',
  ],
  EMBED_SESSION_NOT_FOUND: [404, 'Embed session not found.'],
});
