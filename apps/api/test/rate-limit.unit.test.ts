import { describe, expect, it } from 'bun:test';
import { CLIENT_IP_HEADER, withClientIp } from '../src/auth/rate-limit';

describe('withClientIp', () => {
  it('never passes on an address the client typed', async () => {
    const typed = new Request('http://local/api/auth/sign-in/email', {
      method: 'POST',
      headers: { [CLIENT_IP_HEADER]: '203.0.113.9', 'content-type': 'application/json' },
      body: '{"a":1}',
    });
    const passed = withClientIp(typed);
    // Outside a request temenos knows no address, so none is set.
    expect(passed.headers.get(CLIENT_IP_HEADER)).toBeNull();
    expect(passed.headers.get('content-type')).toBe('application/json');
    expect(await passed.text()).toBe('{"a":1}');
  });
});
