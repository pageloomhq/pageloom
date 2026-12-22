// The mails Better Auth asks for (adr/0237): an invitation to a workspace, and proving an address.
import { sendLetter } from '../common/delivery/letter';
import { env } from '../config/env';

export async function mailInvitation(data: {
  id: string;
  email: string;
  organization: { name: string };
  inviter: { user: { name: string } };
}): Promise<void> {
  const workspace = data.organization.name;
  await sendLetter({
    to: data.email,
    subject: `Join ${workspace} on Pageloom`,
    lead: `${data.inviter.user.name} invites you to the workspace "${workspace}" on Pageloom.`,
    link: `${env.STUDIO_URL.replace(/\/$/, '')}/join/${data.id}`,
    action: 'See the invitation',
    closing: `The invitation is for ${data.email} only.`,
  });
}

export async function mailVerification(data: {
  user: { email: string };
  url: string;
}): Promise<void> {
  await sendLetter({
    to: data.user.email,
    subject: 'Confirm your email for Pageloom',
    lead: 'Open this link to confirm that this address is yours.',
    link: data.url,
    action: 'Confirm my email',
    closing: 'The link works for one hour. If you did not ask for it, ignore this mail.',
  });
}
