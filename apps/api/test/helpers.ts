// Helpers for tests that run the app on a real port and sign in through Better Auth.
import { SQL } from 'bun';
import { app } from '../src/app';

const base = process.env.BETTER_AUTH_URL as string;
let started = false;

/** Starts the app once per test file; the process ends it. */
export function startApp(): string {
  if (!started) {
    app.listen(Number(process.env.PAGELOOM_TEST_PORT));
    started = true;
  }
  return base;
}

/** A response body as JSON, for assertions. */
// biome-ignore lint/suspicious/noExplicitAny: test assertions read fields of any shape.
export const json = (response: Response): Promise<any> => response.json();

export interface Session {
  userId: string;
  email: string;
  cookie: string;
  /** The personal workspace made at sign-up. */
  workspaceId: string;
  call(
    path: string,
    init?: { method?: string; body?: unknown; headers?: Record<string, string> },
  ): Promise<Response>;
}

let seq = 0;

/** A unique address per run, so tests never collide with rows from an earlier run. */
export function uniqueEmail(name: string): string {
  seq += 1;
  return `${name.toLowerCase()}-${Date.now()}-${seq}-${crypto.randomUUID().slice(0, 8)}@example.com`;
}

export const PASSWORD = 'correct horse battery staple';

/** Sends a request as a browser on the app's own origin would, with `cookie` if given. */
export function request(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...init.headers, origin: base };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return fetch(`${base}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

/** The cookies a response sets, as a `cookie` header. */
export function cookiesOf(response: Response, previous = ''): string {
  const jar = new Map(
    previous
      .split('; ')
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair] as const),
  );
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';')[0] as string;
    jar.set(pair.slice(0, pair.indexOf('=')), pair);
  }
  return [...jar.values()].join('; ');
}

export function sessionFrom(userId: string, email: string, cookie: string, workspaceId: string) {
  const session: Session = {
    userId,
    email,
    cookie,
    workspaceId,
    call: (path, init = {}) => request(path, { ...init, cookie: session.cookie }),
  };
  return session;
}

/** Signs up a new user and returns their session and personal workspace. */
export async function signUp(name: string): Promise<Session> {
  startApp();
  const email = uniqueEmail(name);
  const response = await request('/api/auth/sign-up/email', {
    body: { name, email, password: PASSWORD },
  });
  if (response.status !== 200)
    throw new Error(`sign-up: ${response.status} ${await response.text()}`);
  const { user } = (await response.json()) as { user: { id: string } };
  const cookie = cookiesOf(response);
  const list = (await (await request('/v1/workspaces', { cookie })).json()) as { id: string }[];
  return sessionFrom(user.id, email, cookie, (list[0] as { id: string }).id);
}

/**
 * Marks the user's email as verified, as following the link in the verification email would.
 * Better Auth requires it before a user accepts an invitation; no mail provider is set up yet.
 */
export async function verifyEmail(session: Session): Promise<void> {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql`update "user" set email_verified = true where id = ${session.userId}`;
  await sql.close();
}

/** Invites `invitee` to `owner`'s workspace with `role` and accepts it as the invitee. */
export async function addMember(owner: Session, invitee: Session, role: string): Promise<void> {
  const invited = await owner.call('/api/auth/organization/invite-member', {
    body: { email: invitee.email, role, organizationId: owner.workspaceId },
  });
  if (invited.status !== 200) throw new Error(`invite: ${invited.status} ${await invited.text()}`);
  const { id } = (await invited.json()) as { id: string };
  await verifyEmail(invitee);
  const accepted = await invitee.call('/api/auth/organization/accept-invitation', {
    body: { invitationId: id },
  });
  if (accepted.status !== 200)
    throw new Error(`accept: ${accepted.status} ${await accepted.text()}`);
}
