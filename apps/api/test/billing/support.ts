import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';
import { SESSION_COOKIE } from '../../src/core/auth/cookie.js';
import { Csrf } from '../../src/core/auth/csrf.js';
import { JobRunner } from '../../src/core/jobs/job-runner.js';
import { CREEM, FakeCreem, type CreemSubscription } from '../../src/core/providers/creem.js';
import {
  FakeRevenueCat,
  REVENUECAT,
  type RevenueCatEvent,
  type RevenueCatSubscription,
} from '../../src/core/providers/revenuecat.js';
import { type WebhookDelivery } from '../../src/core/providers/webhook.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { fakeMail, resetLimits } from '../helpers/auth.js';
import { createChild } from '../helpers/factories.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';

export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const iso = (ms: number) => new Date(ms).toISOString();
export const fromNow = (ms: number) => new Date(Date.now() + ms);

export const creemOf = (t: TestApp) => t.app.get<FakeCreem>(CREEM);
export const storeOf = (t: TestApp) => t.app.get<FakeRevenueCat>(REVENUECAT);

export const startBilling = (variables?: Record<string, string>) => startApp({ variables });

export interface Billed {
  t: TestApp;
  familyId: string;
  childId: string;
  billingRef: string;
  owner: Person;
  parent: Person;
}

export async function newFamily(t: TestApp): Promise<Billed> {
  const { familyId, childId } = await createKeyedFamily(t);
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const parent = await createPerson(t, { familyId, role: 'PARENT' });
  const { billingRef } = await t.prisma.family.findUniqueOrThrow({ where: { id: familyId } });
  return { t, familyId, childId, billingRef, owner, parent };
}

export const secondChild = (family: Billed) =>
  createChild(family.t.prisma, family.familyId, { createdAt: fromNow(HOUR) });

/** A paid Creem subscription with real dates; `end` is relative to now. */
export function webSubscription(
  family: Pick<Billed, 't' | 'billingRef'>,
  options: Partial<CreemSubscription> & { start?: number; end?: number; tx?: string } = {},
): CreemSubscription {
  const { start = 0, end = 30 * DAY, tx = `tran_${randomUUID()}`, ...overrides } = options;
  const now = Date.now();
  return creemOf(family.t).subscription({
    id: `sub_${randomUUID()}`,
    product: 'prod_fake_month',
    customer: `cust_${randomUUID()}`,
    current_period_start_date: iso(now + start),
    current_period_end_date: iso(now + end),
    updated_at: iso(now),
    last_transaction_id: tx,
    last_transaction: {
      id: tx,
      status: 'paid',
      amount: 399,
      currency: 'USD',
      period_start: now + start,
      period_end: now + end,
    },
    metadata: { familyRef: family.billingRef },
    ...overrides,
  });
}

export function creemDelivery(
  t: TestApp,
  eventType: string,
  object: object,
  createdAt = Date.now(),
): WebhookDelivery {
  const creem = creemOf(t);
  return creem.sign({
    ...creem.event(eventType, object),
    id: `evt_${randomUUID()}`,
    created_at: createdAt,
  });
}

export const postWebhook = (
  t: TestApp,
  provider: 'creem' | 'revenuecat',
  { body, headers }: WebhookDelivery,
) =>
  request(t.server)
    .post(`/v1/webhooks/${provider}`)
    .set('Content-Type', 'application/json')
    .set(headers)
    .send(body);

export async function creem(t: TestApp, eventType: string, object: object): Promise<void> {
  await postWebhook(t, 'creem', creemDelivery(t, eventType, object)).expect(200);
}

export function storeEvent(
  t: TestApp,
  type: string,
  userId: string,
  fields: Partial<RevenueCatEvent> & { end?: number; start?: number } = {},
): RevenueCatEvent {
  const { start = 0, end = 30 * DAY, ...rest } = fields;
  const now = Date.now();
  return storeOf(t).event(type, userId, {
    id: `rc_${randomUUID()}`,
    event_timestamp_ms: now,
    purchased_at_ms: now + start,
    expiration_at_ms: now + end,
    transaction_id: `rc_tx_${randomUUID()}`,
    ...rest,
  });
}

export async function store(t: TestApp, event: RevenueCatEvent): Promise<void> {
  await postWebhook(t, 'revenuecat', storeOf(t).sign(event, new Date())).expect(200);
}

/** What the store API reports for a user. */
export function holds(
  t: TestApp,
  userId: string,
  ...subscriptions: (Partial<RevenueCatSubscription> & { end?: number })[]
): void {
  storeOf(t).subscribers.set(userId, {
    appUserId: userId,
    subscriptions: subscriptions.map(({ end = 30 * DAY, ...fields }) => ({
      productId: 'family_month',
      store: 'app_store',
      purchasedAt: new Date(Date.now() - HOUR),
      expiresAt: fromNow(end),
      transactionId: `rc_tx_${randomUUID()}`,
      sandbox: false,
      refundedAt: null,
      unsubscribeDetectedAt: null,
      billingIssueAt: null,
      gracePeriodExpiresAt: null,
      trial: false,
      ...fields,
    })),
  });
}

export async function announce(t: TestApp, familyId: string, userId: string): Promise<void> {
  await t.prisma.billingIntent.create({
    data: { id: randomUUID(), familyId, userId, provider: 'REVENUECAT' },
  });
}

export const entitlement = (t: TestApp, familyId: string) =>
  t.prisma.familyEntitlement.findUnique({ where: { familyId } });

export const subscriptions = (t: TestApp, familyId: string) =>
  t.prisma.subscription.findMany({
    where: { familyId },
    orderBy: { externalSubscriptionId: 'asc' },
  });

export async function hasAccess(t: TestApp, familyId: string): Promise<boolean> {
  const found = await entitlement(t, familyId);
  return !!found?.accessUntil && found.accessUntil > new Date();
}

export const noticeKinds = async (t: TestApp, userId: string) =>
  (await t.prisma.notice.findMany({ where: { userId } })).map((n) => n.kind).sort();

/** A website session of the same person. */
export async function onWeb(t: TestApp, person: Person) {
  await t.prisma.session.update({ where: { id: person.sessionId }, data: { kind: 'WEB' } });
  const headers = {
    Cookie: `${SESSION_COOKIE}=${person.token}`,
    Origin: 'https://web.test',
    'X-CSRF-Token': t.app.get(Csrf).tokenFor(person.sessionId),
  };
  return (method: 'get' | 'post' | 'put', path: string, body?: object) => {
    const call = request(t.server)[method](`/v1${path}`).set(headers);
    return body ? call.send(body) : call;
  };
}

/** Runs the queued jobs and returns the letters sent to the address since. */
export async function letters(t: TestApp, email: string): Promise<string[]> {
  await resetLimits(t);
  const runner = t.app.get(JobRunner);
  while ((await runner.tick()) > 0);
  expect(await t.prisma.job.count({ where: { kind: 'billing.mail', status: 'READY' } })).toBe(0);
  return fakeMail(t)
    .messages.filter((m) => m.to === email)
    .map((m) => `${m.subject}\n${m.text}`);
}
