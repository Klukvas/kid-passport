import { SyncService } from '../../src/features/billing/sync.service.js';
import { creemOf, DAY, webSubscription } from '../billing/support.js';
import { everyone, table, type RouteFixture, type World } from './world.js';

const F = '/families/:familyId';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);
const checkout = async ({ t }: World) => {
  const created = await creemOf(t).createCheckout({
    productId: 'prod_fake_month',
    requestId: 'matrix',
    customerEmail: 'matrix@test.example',
    successUrl: 'https://web.test/account',
    metadata: {},
  });
  return { params: { checkoutId: created.checkoutId } };
};

/** A subscription of the family, paid by whoever sends the request. */
const subscribed =
  (status: 'active' | 'scheduled_cancel') =>
  async ({ t, familyId, self }: World) => {
    const { billingRef } = await t.prisma.family.findUniqueOrThrow({ where: { id: familyId } });
    const found = webSubscription({ t, billingRef }, { status, end: 30 * DAY });
    await t.app.get(SyncService).apply(found);
    await t.prisma.subscription.updateMany({
      where: { externalSubscriptionId: found.id },
      data: { purchaserUserId: self?.userId ?? null },
    });
    return {};
  };

export default [
  { route: 'GET /billing/plans', webOnly: true, expected: everyone(200) },
  { route: 'GET /billing/fake-checkout/:checkoutId', expected: everyone(200), arrange: checkout },
  { route: 'POST /billing/fake-checkout/:checkoutId', expected: everyone(303), arrange: checkout },
  { route: 'POST /webhooks/creem', expected: everyone(401), arrange: () => ({ body: {} }) },
  { route: 'POST /webhooks/revenuecat', expected: everyone(401), arrange: () => ({ body: {} }) },
  { route: `GET ${F}/billing`, webOnly: true, expected: parents(200) },
  {
    route: `POST ${F}/billing/creem/checkout`,
    webOnly: true,
    expected: parents(201),
    arrange: () => ({ body: { period: 'month' } }),
  },
  {
    route: `POST ${F}/billing/creem/portal`,
    webOnly: true,
    expected: parents(200),
    arrange: subscribed('active'),
  },
  {
    route: `POST ${F}/billing/creem/cancel`,
    webOnly: true,
    expected: parents(200),
    arrange: subscribed('active'),
  },
  {
    route: `POST ${F}/billing/creem/resume`,
    webOnly: true,
    expected: parents(200),
    arrange: subscribed('scheduled_cancel'),
  },
  {
    route: `POST ${F}/billing/creem/change-period`,
    webOnly: true,
    expected: parents(200),
    arrange: async (world) => {
      await subscribed('active')(world);
      return { body: { period: 'year' } };
    },
  },
  { route: `POST ${F}/billing/creem/sync`, webOnly: true, expected: parents(200) },
  { route: `POST ${F}/billing/store-intent`, expected: parents(200) },
  { route: `POST ${F}/billing/store-sync`, expected: parents(200) },
  {
    route: `PUT ${F}/active-child`,
    expected: table(200, 403, 403, 403, 404, 404, 404, 404, 401),
    arrange: ({ childId }) => ({ body: { childId } }),
  },
] satisfies RouteFixture[];
