import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '../../src/core/auth/cookie.js';
import { Csrf } from '../../src/core/auth/csrf.js';
import { listRoutes } from '../../src/core/authz/routes.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
import { type Person } from '../helpers/family.js';
import { ACTORS, buildWorld, type Actor, type RouteFixture } from '../routes/world.js';

const directory = fileURLToPath(new URL('../routes/', import.meta.url));
const files = (await readdir(directory)).filter((name) => name.endsWith('.fixture.ts'));
const fixtures: RouteFixture[] = (
  await Promise.all(files.map((file) => import(`${directory}${file}`)))
).flatMap((module: { default: RouteFixture[] }) => module.default);

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

type Transport = 'bearer' | 'cookie';

/** Turns the session of the actor into a web session and returns the headers of its browser. */
async function browserHeaders({ token, sessionId }: Person): Promise<Record<string, string>> {
  await t.prisma.session.update({ where: { id: sessionId }, data: { kind: 'WEB' } });
  return {
    Cookie: `${SESSION_COOKIE}=${token}`,
    Origin: 'https://web.test',
    'X-CSRF-Token': t.app.get(Csrf).tokenFor(sessionId),
  };
}

async function statusFor(
  fixture: RouteFixture,
  actor: Actor,
  transport: Transport,
): Promise<number> {
  await resetLimits(t);
  const world = await buildWorld(t, actor, fixture.paid);
  const arranged = (await fixture.arrange?.(world)) ?? {};
  const [method, template] = fixture.route.split(' ') as [string, string];
  const params: Record<string, string> = {
    familyId: world.familyId,
    childId: world.childId,
    ...arranged.params,
  };
  const path = template.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name];
    if (!value) throw new Error(`${fixture.route}: the fixture gives no :${name}`);
    return value;
  });
  const verb = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  let call = request(t.server)
    [verb](fixture.absolute ? path : `/v1${path}`)
    .set(arranged.headers ?? {});
  if (world.self) {
    const credentials =
      transport === 'bearer' ? bearer(world.self.token) : await browserHeaders(world.self);
    call = call.set(credentials);
  }
  if (arranged.query) call = call.query(arranged.query);
  if (arranged.body) call = call.send(arranged.body);
  return (await call).status;
}

function expectedFor({ expected, webOnly }: RouteFixture, transport: Transport) {
  if (transport === 'cookie' || !webOnly) return expected;
  // Membership is checked first, so outsiders still get 404.
  return Object.fromEntries(
    ACTORS.map((actor) => [
      actor,
      actor === 'anonymous' || [401, 404].includes(expected[actor]) ? expected[actor] : 403,
    ]),
  );
}

describe('access matrix', () => {
  it('has exactly one fixture for every registered route', () => {
    const registered = listRoutes(t.app).map((route) => `${route.method} ${route.path}`);
    expect(fixtures.map((fixture) => fixture.route).sort()).toEqual(registered.sort());
  });

  describe.each(['bearer', 'cookie'] as const)('with %s sessions', (transport) => {
    it.each(fixtures)('$route', async (fixture) => {
      const actual: Partial<Record<Actor, number>> = {};
      for (const actor of ACTORS) actual[actor] = await statusFor(fixture, actor, transport);
      expect(actual).toEqual(expectedFor(fixture, transport));
    });
  });

  it('leaves a family that is being purged out of /me/access', async () => {
    const { self } = await buildWorld(t, 'purgingFamily');
    for (const path of ['/v1/me/access', '/v1/me/entitlements']) {
      const response = await request(t.server).get(path).set(bearer(self!.token)).expect(200);
      expect(response.body).toEqual({ families: [] });
      expect(response.headers['x-kp-access']).toBe('none');
    }
  });
});
