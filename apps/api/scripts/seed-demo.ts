// Seeds a demo workspace (adr/0236): three people, eight templates and work in progress, all made
// through a running api as people would make them, so every rule and audit event holds.
//
//   DATABASE_URL=postgres://... bun run seed:demo [--url http://localhost:5173] [--name demo]
//
// It signs people up at <name>-dana@, -eli@ and -vera@example.com, with DEMO_PASSWORD or a password
// it makes up and prints once. Run again with the same name it changes nothing; another name makes
// another demo, also after a run that stopped part-way. The database is used only for what no route does: the addresses' beta invites
// (adr/0234), their verified state, and the plan and credits.
import { parseArgs } from 'node:util';
import { starterById } from '@pageloom/templates';
import { SQL } from 'bun';
import { monthlyReport, serviceAgreement } from './demo/templates';

interface Options {
  /** The origin people use: the studio's, or the api's own. */
  url: string;
  databaseUrl: string;
  /** Starts the demo's email addresses. */
  name: string;
  password: string;
  log?(line: string): void;
}

export interface Demo {
  /** False when this name was seeded before. */
  made: boolean;
  workspaceId: string;
  emails: string[];
}

const PEOPLE = [
  { key: 'dana', name: 'Dana Reyes', role: 'owner' },
  { key: 'eli', name: 'Eli Novak', role: 'editor' },
  { key: 'vera', name: 'Vera Lind', role: 'viewer' },
] as const;
const WORKSPACE = 'Harbour Studio';
const CREDITS = 5_000;
/** The owner's invite says so once everything is made. */
const SEEDED = 'Demo, seeded';

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

// biome-ignore lint/suspicious/noExplicitAny: a script reading fields of many answers.
type Json = any;

class Person {
  cookie = '';
  constructor(
    readonly url: string,
    readonly email: string,
  ) {}

  async fetch(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
    return fetch(`${this.url}${path}`, {
      method,
      headers: {
        origin: this.url,
        ...(this.cookie && { cookie: this.cookie }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  }

  async call(path: string, body?: unknown, method?: string): Promise<Json> {
    const response = await this.fetch(path, body, method);
    if (!response.ok) {
      const at = `${method ?? (body === undefined ? 'GET' : 'POST')} ${path}`;
      throw new Error(`${at}: ${response.status} ${await response.text()}`);
    }
    return response.json();
  }

  keepCookies(response: Response) {
    this.cookie = response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ');
  }
}

/** The ID of the first block whose own text contains `words`. */
function blockWith(value: Json, words: string): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if (value.id && Array.isArray(value.runs)) {
    if (value.runs.some((run: Json) => run.text?.includes(words))) return value.id;
  }
  for (const inner of Object.values(value)) {
    const found = blockWith(inner, words);
    if (found) return found;
  }
  return undefined;
}

/** The template with one text changed everywhere it stands. */
const reworded = (template: Json, before: string, after: string): Json =>
  JSON.parse(
    JSON.stringify(template).replaceAll(
      JSON.stringify(before).slice(1, -1),
      JSON.stringify(after).slice(1, -1),
    ),
  );

const sample = (starter: string): Json => starterById(starter)?.template.sampleData ?? {};

export async function seedDemo(options: Options): Promise<Demo> {
  const { url, password, name } = options;
  const log = options.log ?? (() => {});
  const emails = PEOPLE.map(({ key }) => `${name}-${key}@example.com`);
  const sql = new SQL(options.databaseUrl, { max: 1 });
  try {
    const [known] = await sql`select id from "user" where email = ${emails[0]}`;
    if (known) {
      const [workspace] = await sql`
        select organization_id as id from member where user_id = ${known.id} and role = 'owner'
        order by created_at limit 1`;
      const [mark] = await sql`select note from beta_invite where email = ${emails[0]}`;
      if (mark?.note !== SEEDED) {
        throw new Error(`An earlier seed of "${name}" stopped part-way. Use another name.`);
      }
      return { made: false, workspaceId: workspace?.id ?? '', emails };
    }

    // Invited like any beta user, so this works while sign-up is invite-only.
    const people: Person[] = [];
    for (const [i, { name: fullName }] of PEOPLE.entries()) {
      const email = emails[i] as string;
      const token = `pb_${crypto.randomUUID()}${crypto.randomUUID()}`;
      await sql`
        insert into beta_invite (id, email, hash, note, expires_at)
        values (${Bun.randomUUIDv7()}, ${email}, ${sha256(token)}, 'Demo', now() + interval '1 hour')
        on conflict (email) do update
          set hash = excluded.hash, expires_at = excluded.expires_at, revoked_at = null`;
      const person = new Person(url, email);
      const joined = await fetch(`${url}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { origin: url, 'content-type': 'application/json', 'x-pageloom-invite': token },
        body: JSON.stringify({ name: fullName, email, password }),
      });
      if (!joined.ok) throw new Error(`sign-up: ${joined.status} ${await joined.text()}`);
      person.keepCookies(joined);
      people.push(person);
      // example.com has no mailbox to verify, and accepting an invitation needs it.
      await sql`update "user" set email_verified = true where email = ${email}`;
    }
    const [dana, eli, vera] = people as [Person, Person, Person];
    const workspaceId: string = (await dana.call('/v1/workspaces'))[0].id;
    const ws = `/v1/workspaces/${workspaceId}`;
    await dana.call('/api/auth/organization/update', {
      organizationId: workspaceId,
      data: { name: WORKSPACE },
    });
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
      await tx`update workspace_settings set plan = 'pro' where tenant_id = ${workspaceId}`;
      await tx`insert into credit_ledger (id, tenant_id, amount, kind, source, note)
        values (${Bun.randomUUIDv7()}, ${workspaceId}, ${CREDITS}, 'grant', 'demo', 'Demo credits')`;
    });
    for (const [person, role] of [
      [eli, 'editor'],
      [vera, 'viewer'],
    ] as const) {
      const { id } = await dana.call('/api/auth/organization/invite-member', {
        email: person.email,
        role,
        organizationId: workspaceId,
      });
      await person.call('/api/auth/organization/accept-invitation', { invitationId: id });
    }
    await dana.call(`${ws}/settings`, { archiveDays: 30 }, 'PATCH');
    log('people and workspace');

    const template = async (body: Json): Promise<string> =>
      (await eli.call(`${ws}/templates`, body)).id;
    const release = async (id: string, version = 1) => {
      await eli.call(`${ws}/templates/${id}/publish`, {});
      for (const environment of ['staging', 'production']) {
        await dana.call(`${ws}/templates/${id}/environments/${environment}`, { version }, 'PUT');
      }
    };

    const invoice = await template({
      name: 'Client invoice',
      starter: 'invoice',
      folder: 'Finance',
      tags: ['invoice', 'eu'],
    });
    const receipt = await template({
      name: 'Shop receipt',
      starter: 'receipt',
      folder: 'Finance',
      tags: ['receipt'],
    });
    const report = await template({
      name: 'Monthly studio report',
      template: monthlyReport,
      folder: 'Finance/Reports',
      tags: ['report', 'charts'],
    });
    const quote = await template({
      name: 'Project quote',
      starter: 'quote-swiss',
      folder: 'Sales',
      tags: ['quote'],
    });
    const agreement = await template({
      name: 'Service agreement',
      template: serviceAgreement,
      folder: 'Sales',
      tags: ['contract', 'signature'],
    });
    const certificate = await template({
      name: 'Workshop certificate',
      starter: 'certificate-quiet-luxury',
      folder: 'Workshops',
      tags: ['certificate'],
    });
    await template({ name: 'Letter to clients', starter: 'letter', folder: 'Letters', tags: [] });
    const slip = await template({
      name: 'Packing slip',
      starter: 'packing-slip',
      folder: 'Shipping',
      tags: ['shipping'],
    });
    await Promise.all([receipt, report, agreement, certificate, slip].map((id) => release(id)));

    // The invoice has a second version to compare with the first.
    await release(invoice);
    const first = await eli.call(`${ws}/templates/${invoice}`);
    await eli.call(
      `${ws}/templates/${invoice}/draft`,
      { template: reworded(first.draft, 'PAYMENT', 'HOW TO PAY'), revision: first.draftRevision },
      'PUT',
    );
    await release(invoice, 2);
    log('templates');

    // A review under way: a comment thread, a suggestion, and a quote waiting for approval.
    const second = await eli.call(`${ws}/templates/${invoice}`);
    const payment = blockWith(second.draft, 'Bank transfer');
    const comments = `${ws}/templates/${invoice}/comments`;
    const thread = await vera.call(comments, {
      body: 'Clients keep asking where to pay. Could this say it more plainly?',
      ...(payment && { blockId: payment }),
    });
    await eli.call(comments, {
      body: 'Good point. Suggest the words you want and I will take them in.',
      threadId: thread.id,
    });
    await vera.call(`${ws}/templates/${invoice}/suggestions`, {
      template: reworded(second.draft, 'Bank transfer to IBAN', 'Please pay by bank transfer to'),
      baseRevision: second.draftRevision,
      summary: 'Say plainly how to pay',
    });
    await dana.call(`${ws}/templates/${quote}/approvals`, { required: 1, approvers: [] }, 'PUT');
    await eli.call(`${ws}/templates/${quote}/publish-requests`, {
      note: 'Ready for the January price list.',
    });
    log('review');

    // Documents made: one now, one spreadsheet's worth, and a schedule (off, so it spends nothing).
    const made = await eli.fetch(`${ws}/templates/${invoice}/generate`, {
      environment: 'production',
      data: sample('invoice'),
    });
    if (!made.ok) throw new Error(`generate: ${made.status} ${await made.text()}`);
    await made.arrayBuffer();
    const guests = [
      'Amara Okafor',
      'Kenji Watanabe',
      'Elena Petrova',
      'Rahul Mehta',
      'Lena Hoffmann',
    ];
    await eli.call(`${ws}/jobs`, {
      templateId: certificate,
      environment: 'production',
      output: 'zip',
      nameField: 'name',
      fileName: 'workshop-certificates',
      records: guests.map((guest, i) => ({
        ...sample('certificate'),
        name: guest,
        id: `C-2026-${String(458 + i).padStart(4, '0')}`,
      })),
    });
    await eli.call(`${ws}/schedules`, {
      name: 'Studio report, first of the month',
      templateId: report,
      environment: 'production',
      cron: '0 8 1 * *',
      timeZone: 'Europe/Dublin',
      records: [monthlyReport.sampleData],
      output: 'merged',
      enabled: false,
    });
    log('documents');

    await eli.call(`${ws}/templates/${receipt}/public-links`, {
      name: 'Receipt desk',
      environment: 'production',
      mode: 'test',
    });
    // Nobody is mailed: the signers are made up.
    await eli.call(`${ws}/templates/${agreement}/signing-requests`, {
      name: 'Agreement with Lakeside Dental',
      environment: 'production',
      data: serviceAgreement.sampleData,
      signers: [
        { name: 'Priya Raman', email: 'priya@example.com', fields: ['sign.client'] },
        { name: 'Dana Reyes', email: dana.email, fields: ['sign.studio'] },
      ],
      notify: false,
    });
    await dana.call(`${ws}/api-keys`, { name: 'Website (test)', mode: 'test' });
    await sql`update beta_invite set note = ${SEEDED} where email = ${emails[0]}`;
    log('form link, signing request and key');
    return { made: true, workspaceId, emails };
  } finally {
    await sql.close();
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', default: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000' },
      name: { type: 'string', default: 'demo' },
    },
  });
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Set DATABASE_URL to the database the api uses.');
  if (!/^[a-z0-9]{1,30}$/.test(values.name)) {
    throw new Error('--name takes lower-case letters and digits, at most 30.');
  }
  const given = process.env.DEMO_PASSWORD;
  const password = given ?? Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('hex');
  if (password.length < 12) throw new Error('DEMO_PASSWORD needs at least 12 characters.');
  const url = values.url.replace(/\/$/, '');
  const demo = await seedDemo({
    url,
    databaseUrl,
    name: values.name,
    password,
    log: (line) => console.log(`made: ${line}`),
  });
  console.log(
    demo.made
      ? `Demo workspace at ${url}/w/${demo.workspaceId}/templates`
      : `The demo "${values.name}" exists already; nothing changed. Use --name for another.`,
  );
  for (const [i, email] of demo.emails.entries()) console.log(`${PEOPLE[i]?.role}: ${email}`);
  if (demo.made && !given) console.log(`password (shown once): ${password}`);
}
