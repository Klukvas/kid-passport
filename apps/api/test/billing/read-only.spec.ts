import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Controller, Post } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Policy, planModes } from '../../src/core/authz/declarations.js';
import { listRoutes, type Route } from '../../src/core/authz/routes.js';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
import { createKeyedFamily, createPerson } from '../helpers/family.js';
import { type RouteFixture, type World } from '../routes/world.js';
import { creem, DAY, HOUR, onWeb, webSubscription } from './support.js';

/** No feature route needs the plan yet; this one keeps that branch of the rule covered. */
@Controller('families/:familyId/paid-fixture')
class PaidFeature {
  @Policy('family.write', { plan: 'FAM' })
  @Post()
  add() {
    return {};
  }
}

const directory = fileURLToPath(new URL('../routes/', import.meta.url));
const files = (await readdir(directory)).filter((name) => name.endsWith('.fixture.ts'));
const fixtures: RouteFixture[] = [
  ...(await Promise.all(files.map((file) => import(`${directory}${file}`)))).flatMap(
    (module: { default: RouteFixture[] }) => module.default,
  ),
  { route: 'POST /families/:familyId/paid-fixture', expected: {} as never },
];

/** Refused by a quota inside the service rather than by the mode of the route. */
const QUOTAS: Record<string, string> = { 'POST /families/:familyId/children': 'PLAN_LIMIT' };

let t: TestApp;
let routes: Route[];
beforeAll(async () => {
  t = await startApp({ controllers: [PaidFeature] });
  routes = listRoutes(t.app).filter((route) => route.declarations[0]?.type === 'policy');
});
afterAll(() => t.close());

/** A family whose plan was bought, used and has run out, with two children. */
async function lapsed(): Promise<World & { inactive: string }> {
  const { familyId, childId } = await createKeyedFamily(t);
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const { billingRef } = await t.prisma.family.findUniqueOrThrow({ where: { id: familyId } });
  const found = webSubscription({ t, billingRef }, { start: -40 * DAY, end: -10 * DAY });
  await creem(t, 'subscription.paid', found);
  await creem(t, 'subscription.canceled', {
    ...found,
    status: 'canceled',
    updated_at: new Date(Date.now() + HOUR).toISOString(),
  });
  const first = await t.prisma.child.findUniqueOrThrow({ where: { id: childId } });
  const inactive = randomUUID();
  const cipher = await t.app.get(FamilyCryptoService).forFamily(familyId);
  await t.prisma.child.create({
    data: {
      id: inactive,
      familyId,
      firstNameEnc: cipher.encrypt(
        { table: 'children', column: 'firstNameEnc', rowId: inactive },
        'Second',
      ),
      birthDate: first.birthDate,
      createdAt: new Date(first.createdAt.getTime() + HOUR),
    },
  });
  return { t, actor: 'owner', familyId, childId, owner, self: owner, inactive };
}

async function send(route: Route, world: World) {
  const name = `${route.method} ${route.path}`;
  const fixture = fixtures.find((f) => f.route === name)!;
  const arranged = (await fixture.arrange?.(world)) ?? {};
  const params: Record<string, string> = {
    familyId: world.familyId,
    childId: world.childId,
    ...arranged.params,
  };
  const path = route.path.replace(/:(\w+)/g, (_, key: string) => params[key]!);
  await resetLimits(t);
  let response;
  if (fixture.webOnly) {
    const web = await onWeb(t, world.self!);
    response = await web(route.method.toLowerCase() as 'get' | 'post' | 'put', path, arranged.body);
  } else {
    const verb = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    let call = request(t.server)[verb](`/v1${path}`).set(bearer(world.self!.token));
    if (arranged.headers) call = call.set(arranged.headers);
    if (arranged.query) call = call.query(arranged.query);
    if (arranged.body) call = call.send(arranged.body);
    response = await call;
  }
  return { status: response.status, code: response.body?.error?.code as string | undefined };
}

const modesOf = (route: Route) => {
  const declaration = route.declarations[0]!;
  return declaration.type === 'policy'
    ? { modes: planModes(declaration), safety: !!declaration.safety }
    : { modes: [], safety: false };
};

describe('after the plan has ended', () => {
  it('applies the mode of every family route to a child that is no longer active', async () => {
    const seen = new Set<string>();
    for (const route of routes) {
      const name = `${route.method} ${route.path}`;
      const world = await lapsed();
      const onChild = route.path.includes(':childId');
      const result = await send(route, onChild ? { ...world, childId: world.inactive } : world);
      const { modes, safety } = modesOf(route);
      const restricted = route.method !== 'GET' && route.method !== 'DELETE';
      let expected: string | undefined;
      if (restricted && modes.includes('FAM')) expected = 'PLAN_REQUIRED';
      else if (restricted && modes.includes('RW')) expected = 'CHILD_READ_ONLY';
      else expected = QUOTAS[name];
      if (expected) {
        expect(result, name).toEqual({ status: 402, code: expected });
        seen.add(expected);
      } else {
        // Reading, deleting, allergies, medications, blood group and the emergency card.
        expect(result.status, name).not.toBe(402);
        expect(result.status, name).toBeLessThan(500);
        if (safety) seen.add('safety');
      }
    }
    expect([...seen].sort()).toEqual(['CHILD_READ_ONLY', 'PLAN_LIMIT', 'PLAN_REQUIRED', 'safety']);
  });

  it('leaves the active child fully writable', async () => {
    for (const route of routes) {
      if (!route.path.includes(':childId') || modesOf(route).modes.includes('FAM')) continue;
      const result = await send(route, await lapsed());
      expect(result.status, `${route.method} ${route.path}`).not.toBe(402);
    }
  });

  it('keeps every child, marks the others read-only and follows the choice of the owner', async () => {
    const world = await lapsed();
    const call = (path: string) =>
      request(t.server).get(`/v1/families/${world.familyId}${path}`).set(bearer(world.owner.token));
    const writable = async () =>
      Object.fromEntries(
        (await call('/children').expect(200)).body.children.map(
          (child: { id: string; writable: boolean }) => [child.id, child.writable],
        ),
      );
    expect(await writable()).toEqual({ [world.childId]: true, [world.inactive]: false });
    await request(t.server)
      .put(`/v1/families/${world.familyId}/active-child`)
      .set(bearer(world.owner.token))
      .send({ childId: world.inactive })
      .expect(200);
    expect(await writable()).toEqual({ [world.childId]: false, [world.inactive]: true });
    expect(await t.prisma.child.count({ where: { familyId: world.familyId } })).toBe(2);
    const { body } = await request(t.server)
      .get('/v1/me/entitlements')
      .set(bearer(world.owner.token))
      .expect(200);
    expect(body.families[0]).toMatchObject({ plan: 'free', activeChildId: world.inactive });
  });
});
