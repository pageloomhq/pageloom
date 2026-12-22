import { expect, test } from 'bun:test';
import { parseEmails } from './invite-emails';

test('takes addresses from lists and mail headers, once each', () => {
  expect(parseEmails('a@x.com, B@x.com;\nBea Lee <bea@x.com>\na@x.com nobody')).toEqual([
    'a@x.com',
    'b@x.com',
    'bea@x.com',
  ]);
  expect(parseEmails(' ')).toEqual([]);
});
