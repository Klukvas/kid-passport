import { describe, expect, it } from 'vitest';
import {
  createChildSchemaFor,
  familyEntitlementSchema,
  formatAccessHeader,
  parseAccessHeader,
  requestCodeSchema,
  updateMeSchema,
  verifyCodeSchema,
} from '../src/index.js';

const id = '7f3c2a10-1111-4222-8333-944445555666';

describe('request schemas', () => {
  it('normalises the e-mail and reports field codes', () => {
    expect(requestCodeSchema.parse({ email: ' Mama@Example.COM ', locale: 'uk' }).email).toBe(
      'mama@example.com',
    );
    const bad = createChildSchemaFor('2026-06-01').safeParse({
      firstName: ' ',
      birthDate: '2026-02-30',
    });
    expect(bad.error?.issues.map((i) => i.message)).toEqual(['required', 'invalid_date']);
  });

  it('accepts login codes of six or twelve digits only', () => {
    const verify = (code: string) =>
      verifyCodeSchema.safeParse({
        challengeId: id,
        email: 'a@example.com',
        code,
        client: 'mobile',
      }).success;
    expect([6, 8, 12].map((n) => verify('1'.repeat(n)))).toEqual([true, false, true]);
  });

  it('does not let the e-mail be changed', () => {
    expect(updateMeSchema.safeParse({ email: 'a@example.com' }).success).toBe(false);
  });
});

describe('responses', () => {
  it('rejects a price in the entitlements', () => {
    expect(Object.keys(familyEntitlementSchema.shape).join()).not.toMatch(/price|currency/i);
    expect(familyEntitlementSchema.safeParse({ price: 399 }).success).toBe(false);
  });

  it('round-trips the access header and ignores a malformed one', () => {
    const entries = [{ familyId: id, version: 3, role: 'NANNY' as const }];
    expect(parseAccessHeader(formatAccessHeader(entries))).toEqual(entries);
    expect(formatAccessHeader([])).toBe('none');
    expect(parseAccessHeader('none')).toEqual([]);
    expect(parseAccessHeader('')).toBeNull();
    expect(parseAccessHeader(null)).toBeNull();
    expect(parseAccessHeader('<html>')).toBeNull();
  });
});
