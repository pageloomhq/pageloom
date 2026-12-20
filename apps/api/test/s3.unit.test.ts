import { describe, expect, it } from 'bun:test';
import { objectUrl, sha256Hex, signV4 } from '../src/common/delivery/s3';

// The examples of AWS's "Signature Version 4: header-based authentication" page for S3.
const credentials = {
  region: 'us-east-1',
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  now: new Date('2013-05-24T00:00:00Z'),
};

const signature = (authorization: string | undefined) =>
  /Signature=([0-9a-f]{64})/.exec(authorization ?? '')?.[1];

describe('S3 signature version 4', () => {
  it('signs the GET object example', async () => {
    const headers = await signV4({
      ...credentials,
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { range: 'bytes=0-9' },
      payloadHash: await sha256Hex(''),
    });
    expect(headers.authorization).toContain(
      'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date',
    );
    expect(signature(headers.authorization)).toBe(
      'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('signs the PUT object example, with a key that needs encoding', async () => {
    const body = new TextEncoder().encode('Welcome to Amazon S3.');
    const url = objectUrl(
      {
        endpoint: 'https://s3.amazonaws.com',
        region: 'us-east-1',
        bucket: 'examplebucket',
        accessKeyId: '',
        secretAccessKey: '',
        pathStyle: false,
      },
      'test$file.text',
    );
    expect(url.toString()).toBe('https://examplebucket.s3.amazonaws.com/test%24file.text');
    const headers = await signV4({
      ...credentials,
      method: 'PUT',
      url,
      headers: {
        date: 'Fri, 24 May 2013 00:00:00 GMT',
        'x-amz-storage-class': 'REDUCED_REDUNDANCY',
      },
      payloadHash: await sha256Hex(body),
    });
    expect(signature(headers.authorization)).toBe(
      '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd',
    );
  });

  it('addresses a bucket by path when asked', () => {
    const url = objectUrl(
      {
        endpoint: 'https://minio.example.com',
        region: 'auto',
        bucket: 'docs',
        accessKeyId: '',
        secretAccessKey: '',
        pathStyle: true,
      },
      'invoices/2026 12/a.pdf',
    );
    expect(url.toString()).toBe('https://minio.example.com/docs/invoices/2026%2012/a.pdf');
  });
});
