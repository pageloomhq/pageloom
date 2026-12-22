// Short account mails: a line of text, one link, a closing line. Mail is mocked until the product is
// complete (adr/0169).
import { Mail, provider } from 'temenos';
import { env } from '../../config/env';

interface Letter {
  to: string;
  subject: string;
  lead: string;
  link: string;
  /** The link's words in the HTML version. */
  action: string;
  closing: string;
  idempotencyKey?: string;
}

/** Sends it; answers whether the provider took it. The address is never logged. */
export async function sendLetter(letter: Letter): Promise<boolean> {
  const { to, subject, lead, link, action, closing, idempotencyKey } = letter;
  const html = [
    'Hello,',
    Bun.escapeHTML(lead),
    `<a href="${Bun.escapeHTML(link)}">${Bun.escapeHTML(action)}</a>`,
    Bun.escapeHTML(closing),
  ];
  try {
    await provider(Mail).send({
      to,
      // A workspace's name can hold a line break; a subject cannot.
      subject: subject.replace(/[\r\n]+/g, ' '),
      text: ['Hello,', lead, link, closing].join('\n\n'),
      html: `<!doctype html><html><body>${html.map((p) => `<p>${p}</p>`).join('')}</body></html>`,
      from: `"Pageloom" <${env.MAIL_FROM}>`,
      ...(idempotencyKey && { idempotencyKey }),
    });
    return true;
  } catch (error) {
    console.error('mail not accepted', error instanceof Error ? error.name : 'error');
    return false;
  }
}
