// A stand-in mail provider (adr/0169): mail stays mocked until the product is complete (Akhil's
// rule). It provides temenos's `Mail` contract, as `@temenosjs/resend` and `@temenosjs/smtp` do, so
// going live swaps this plugin for one of theirs. Sent mail is kept in memory (the last 200) and
// shown by a hidden route, so the studio's journeys can follow a link from a delivery mail.
// Development and tests only.
import { definePlugin, Mail, type MailMessage, routes, t } from 'temenos';

const kept: (MailMessage & { id: string; at: string })[] = [];

const Kept = t.Object({
  id: t.String(),
  at: t.String(),
  to: t.Array(t.String()),
  from: t.Union([t.String(), t.Null()]),
  replyTo: t.Union([t.String(), t.Null()]),
  subject: t.String(),
  text: t.String(),
  html: t.String(),
});

/** Mail the mock has sent, newest first; for tests. */
export function mockMailbox(to?: string) {
  return kept
    .filter((m) => !to || [m.to].flat().some((a) => a.toLowerCase() === to.toLowerCase()))
    .map((m) => ({
      id: m.id,
      at: m.at,
      to: [m.to].flat(),
      from: m.from ?? null,
      replyTo: m.replyTo ?? null,
      subject: m.subject,
      text: m.text ?? '',
      html: m.html ?? '',
    }))
    .reverse();
}

export const mockMail = definePlugin({
  name: 'mock-mail',
  provides: Mail,
  routes: () =>
    routes('/v1/dev/mail', { tag: 'Delivery', public: true }).get(
      '/',
      ({ query }) => mockMailbox(query.to),
      {
        query: t.Object({ to: t.Optional(t.String({ maxLength: 320 })) }),
        response: t.Array(Kept),
        detail: { description: 'Mail the mock provider sent (mail is mocked).', hide: true },
      },
    ),
  setup: ({ provide }) => {
    // Anyone could read every mail sent: never in production.
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MAIL=mock is for development; install a mail provider for production.');
    }
    provide(Mail, {
      async send(message: MailMessage) {
        const id = `mock_${Bun.randomUUIDv7()}`;
        // A retry with the same key is not sent twice, as Resend does.
        if (message.idempotencyKey) {
          const before = kept.find((m) => m.idempotencyKey === message.idempotencyKey);
          if (before) return { id: before.id };
        }
        kept.push({ ...message, id, at: new Date().toISOString() });
        if (kept.length > 200) kept.shift();
        return { id };
      },
    });
  },
});
