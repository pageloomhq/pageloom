import { describe, expect, it } from 'bun:test';
import { DEV_PRIVATE_KEY, signLicence } from '../scripts/licence';
import { GRACE_DAYS, type Licence, statusAt, verifyLicence } from '../src/common/licence';

const licence: Licence = {
  id: 'lic-1',
  keyId: 'dev-2026',
  customer: 'Acme',
  plan: 'business',
  issuedAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2027-01-01T00:00:00.000Z',
};

describe('licences (adr/0190)', () => {
  it('accepts a signed licence and refuses changed ones', async () => {
    const text = await signLicence(licence);
    expect(await verifyLicence(text, false)).toEqual({ licence });
    const [prefix, payload, signature] = text.split('.') as [string, string, string];
    const richer = Buffer.from(JSON.stringify({ ...licence, plan: 'enterprise' })).toString(
      'base64url',
    );
    expect(await verifyLicence(`${prefix}.${richer}.${signature}`, false)).toEqual({
      problem: 'The licence signature does not match.',
    });
    const last = signature.endsWith('A') ? 'B' : 'A';
    expect(
      'problem' in
        (await verifyLicence(`${prefix}.${payload}.${signature.slice(0, -1)}${last}`, false)),
    ).toBe(true);
    expect(await verifyLicence('nonsense', false)).toEqual({ problem: 'Not a Pageloom licence.' });
    expect(await verifyLicence(await signLicence({ ...licence, keyId: 'other' }), false)).toEqual({
      problem: 'The licence was signed with an unknown key.',
    });
  });

  it('refuses development licences in production', async () => {
    expect(await verifyLicence(await signLicence(licence), true)).toEqual({
      problem: 'Development licences do not work in production.',
    });
    expect(DEV_PRIVATE_KEY.length).toBeGreaterThan(0);
  });

  it('gives grace days after the end, then read-only', () => {
    const end = Date.parse(licence.expiresAt);
    expect(statusAt(licence, new Date(end - 1)).status).toBe('active');
    expect(statusAt(licence, new Date(end)).status).toBe('grace');
    const readOnly = end + GRACE_DAYS * 86_400_000;
    expect(statusAt(licence, new Date(readOnly - 1)).status).toBe('grace');
    expect(statusAt(licence, new Date(readOnly))).toEqual({
      status: 'expired',
      readOnlyFrom: new Date(readOnly).toISOString(),
    });
  });
});
