import { describe, expect, it } from 'vitest';
import { billingMail } from '../../src/features/billing/mail/billing-mail.js';

const KINDS = [
  'active',
  'canceled',
  'paymentFailed',
  'ended',
  'refunded',
  'doubleSubscription',
  'payerLeft',
] as const;

describe('billing letters', () => {
  it.each(['uk', 'pl', 'en'] as const)('are complete in %s for both sources', (locale) => {
    for (const kind of KINDS) {
      for (const source of ['web', 'store'] as const) {
        const { subject, text } = billingMail('a@test.example', locale, 'Europe/Kyiv', {
          kind,
          source,
          date: new Date('2026-05-01T12:00:00Z'),
          amount: 399,
          currency: 'USD',
        });
        expect(subject).toBeTruthy();
        expect(text).toBeTruthy();
        expect(`${subject}${text}`).not.toMatch(/\{\{|undefined|null|NaN|\.\./);
      }
    }
  });

  it('name the date and the amount of a payment', () => {
    const { text } = billingMail('a@test.example', 'en', 'Europe/Warsaw', {
      kind: 'active',
      source: 'web',
      date: new Date('2026-05-01T12:00:00Z'),
      amount: 2900,
      currency: 'USD',
    });
    expect(text).toContain('2026');
    expect(text).toContain('29.00');
  });
});
