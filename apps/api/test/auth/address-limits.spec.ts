import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addressSubject } from '../../src/core/rate-limit/address-subject.js';
import { LoginCodeService } from '../../src/features/auth/login-code.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { newEmail, resetLimits } from '../helpers/auth.js';

describe('address of a per-IP limit', () => {
  it.each([
    ['192.0.2.7', '192.0.2.7'],
    ['::ffff:192.0.2.7', '192.0.2.7'],
    ['::FFFF:c000:0207', '192.0.2.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['', ''],
  ])('%s counts as %s', (address, subject) => {
    expect(addressSubject(address)).toBe(subject);
  });
});

describe('limits of the login routes', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp();
  });
  afterAll(() => t.close());

  it('counts a whole IPv6 /64 and both forms of an IPv4 address as one client', async () => {
    const codes = t.app.get(LoginCodeService);
    const limited = { code: 'RATE_LIMITED' };
    for (let i = 1; i <= 30; i += 1) await codes.request(newEmail(), 'uk', `2001:db8::${i}`);
    await expect(codes.request(newEmail(), 'uk', '2001:db8::ffff')).rejects.toMatchObject(limited);

    await resetLimits(t);
    const email = newEmail();
    await codes.request(email, 'uk', '192.0.2.1');
    await expect(codes.request(email, 'uk', '::ffff:192.0.2.1')).rejects.toMatchObject(limited);

    const input = {
      challengeId: '00000000-0000-4000-8000-000000000000',
      email,
      code: '000000',
      client: 'mobile' as const,
    };
    for (let i = 1; i <= 30; i += 1) {
      await expect(codes.verify(input, `2001:db8:9::${i}`)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
    await expect(codes.verify(input, '2001:db8:9::ffff')).rejects.toMatchObject(limited);
  });
});
