// Makes signing keys and self-hosted licences (build item 5.12a, adr/0190).
//
//   bun scripts/licence.ts keygen
//     prints a new key pair: add the public half to KEYS in src/common/licence.ts, keep the private
//     half offline (never in the repository or the environment of a running service).
//   bun scripts/licence.ts sign --customer "Acme" --plan business --days 365 [--key-id ID] [--id ID]
//     prints a licence; signs with the private key in PAGELOOM_LICENCE_PRIVATE_KEY (base64url
//     PKCS#8), or with the development key `dev-2026` when that is unset. Development licences are
//     refused when NODE_ENV is production.
import { parseArgs } from 'node:util';
import { LICENCE_PLANS, type Licence } from '../src/common/licence';

/** The development key's private half: public on purpose, refused in production. */
export const DEV_PRIVATE_KEY = 'MC4CAQAwBQYDK2VwBCIEIOMI-fi7DJ5CQmPMjonRP6tQK-fJcNe-t2JCrz437nNj';

const b64 = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(bytes as ArrayBuffer).toString('base64url');

/** Signs `licence` with a base64url PKCS#8 Ed25519 private key. */
export async function signLicence(licence: Licence, privateKey = DEV_PRIVATE_KEY): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Buffer.from(privateKey, 'base64url'),
    'Ed25519',
    false,
    ['sign'],
  );
  const payload = new TextEncoder().encode(JSON.stringify(licence));
  const signature = await crypto.subtle.sign('Ed25519', key, payload);
  return `pageloom-licence-1.${b64(payload)}.${b64(signature)}`;
}

async function keygen() {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as unknown as CryptoKeyPair;
  process.stdout.write(`public  ${b64(await crypto.subtle.exportKey('raw', pair.publicKey))}\n`);
  process.stdout.write(`private ${b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey))}\n`);
}

async function sign(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      customer: { type: 'string' },
      plan: { type: 'string', default: 'business' },
      days: { type: 'string', default: '365' },
      'key-id': { type: 'string' },
      id: { type: 'string' },
    },
  });
  const plan = values.plan as Licence['plan'];
  if (!values.customer || !LICENCE_PLANS.includes(plan)) {
    throw new Error(`Give --customer and --plan (${LICENCE_PLANS.join(', ')}).`);
  }
  const privateKey = process.env.PAGELOOM_LICENCE_PRIVATE_KEY;
  const now = new Date();
  const licence: Licence = {
    id: values.id ?? crypto.randomUUID(),
    keyId: values['key-id'] ?? (privateKey ? '' : 'dev-2026'),
    customer: values.customer,
    plan,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + Number(values.days) * 86_400_000).toISOString(),
  };
  if (!licence.keyId) throw new Error('Give --key-id for the private key.');
  process.stdout.write(`${await signLicence(licence, privateKey ?? DEV_PRIVATE_KEY)}\n`);
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'keygen') await keygen();
  else if (command === 'sign') await sign(rest);
  else throw new Error('Use: bun scripts/licence.ts keygen | sign --customer NAME --plan PLAN');
}
