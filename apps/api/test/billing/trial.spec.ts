import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type TestApp } from '../helpers/app.js';
import { resetLimits } from '../helpers/auth.js';
import { addMember } from '../helpers/factories.js';
import { creem, creemOf, DAY, newFamily, onWeb, startBilling, webSubscription } from './support.js';

// The product is sold without a trial today; the rule must hold when one is configured.
vi.mock('@kp/config', async (original) => ({
  ...(await original<typeof import('@kp/config')>()),
  webTrialDays: 7,
}));

let t: TestApp;
beforeAll(async () => {
  t = await startBilling();
});
afterAll(() => t.close());

describe('trial', () => {
  it('is offered once per family and once per payer', async () => {
    const create = vi.spyOn(creemOf(t), 'createCheckout');
    const trialOf = async (familyId: string, person: Parameters<typeof onWeb>[1]) => {
      await resetLimits(t);
      const web = await onWeb(t, person);
      await web('post', `/families/${familyId}/billing/creem/checkout`, {
        period: 'month',
      }).expect(201);
      return create.mock.calls.at(-1)![0].trialDays;
    };

    const fresh = await newFamily(t);
    expect(await trialOf(fresh.familyId, fresh.owner)).toBe(7);

    const used = await newFamily(t);
    const old = webSubscription(used, { start: -60 * DAY, end: -30 * DAY });
    await creem(t, 'subscription.paid', old);
    await creem(t, 'subscription.canceled', {
      ...old,
      status: 'canceled',
      updated_at: new Date(Date.now() + 1000).toISOString(),
    });
    await t.prisma.subscription.updateMany({
      where: { externalSubscriptionId: old.id },
      data: { purchaserUserId: used.owner.userId },
    });
    expect(await trialOf(used.familyId, used.parent)).toBeUndefined();

    // The same payer in a new family.
    const next = await newFamily(t);
    await addMember(t.prisma, next.familyId, used.owner.userId, 'PARENT');
    const { sessionId, token } = used.owner;
    expect(
      await trialOf(next.familyId, { ...next.owner, userId: used.owner.userId, sessionId, token }),
    ).toBeUndefined();
  });
});
