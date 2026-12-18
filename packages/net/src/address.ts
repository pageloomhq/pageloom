// Which IP addresses a server-side fetch may reach (adr/0140). Anything that is not a public
// unicast address is refused: loopback, private, link-local, carrier-grade NAT, multicast,
// documentation and reserved ranges, and IPv6 forms that embed an IPv4 address.
import { isIP } from 'node:net';

type Range = readonly [base: bigint, bits: number, size: 32 | 128];

const v4 = (text: string): bigint =>
  text.split('.').reduce((n, part) => (n << 8n) | BigInt(Number(part)), 0n);

function v6(text: string): bigint {
  let source = text.toLowerCase();
  const zone = source.indexOf('%');
  if (zone >= 0) source = source.slice(0, zone);
  // A trailing dotted IPv4 (`::ffff:1.2.3.4`) becomes two groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(source);
  if (dotted) {
    const n = v4(dotted[1] as string);
    source = `${source.slice(0, -dotted[1]!.length)}${((n >> 16n) & 0xffffn).toString(16)}:${(n & 0xffffn).toString(16)}`;
  }
  const [head, tail] = source.split('::') as [string, string | undefined];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return groups.reduce((n, g) => (n << 16n) | BigInt(Number.parseInt(g || '0', 16)), 0n);
}

const range4 = (cidr: string): Range => {
  const [base, bits] = cidr.split('/') as [string, string];
  return [v4(base), Number(bits), 32];
};
const range6 = (cidr: string): Range => {
  const [base, bits] = cidr.split('/') as [string, string];
  return [v6(base), Number(bits), 128];
};

const BLOCKED_V4: readonly Range[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
].map(range4);

const BLOCKED_V6: readonly Range[] = [
  '::/128',
  '::1/128',
  '::ffff:0:0/96', // IPv4-mapped: checked as IPv4 below
  '64:ff9b::/96', // NAT64
  '64:ff9b:1::/48',
  '100::/64',
  '2001::/23', // IETF protocol assignments, Teredo included
  '2001:db8::/32',
  '2002::/16', // 6to4
  'fc00::/7',
  'fe80::/10',
  'fec0::/10',
  'ff00::/8',
].map(range6);

const inRange = (n: bigint, [base, bits, size]: Range): boolean => {
  const shift = BigInt(size - bits);
  return n >> shift === base >> shift;
};

/** Whether `address` (an IP literal) is a public unicast address a fetch may reach. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address.split('%')[0] as string);
  if (family === 4) {
    const n = v4(address);
    return !BLOCKED_V4.some((r) => inRange(n, r));
  }
  if (family === 6) {
    const n = v6(address);
    // IPv4-mapped and IPv4-compatible addresses are judged by the IPv4 inside.
    if (n >> 32n === 0xffffn || n >> 32n === 0n) {
      const inner = n & 0xffffffffn;
      if (n >> 32n === 0n && inner <= 1n) return false;
      const text = [24n, 16n, 8n, 0n].map((s) => String((inner >> s) & 0xffn)).join('.');
      return isPublicAddress(text);
    }
    if (inRange(n, range6('2000::/3'))) return !BLOCKED_V6.some((r) => inRange(n, r));
    return false; // outside global unicast
  }
  return false;
}
