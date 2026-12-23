import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRoutes } from '../../src/core/authz/routes.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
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

async function statusFor(fixture: RouteFixture, actor: Actor): Promise<number> {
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
    [verb](`/v1${path}`)
    .set(arranged.headers ?? {});
  if (world.self) call = call.set(bearer(world.self.token));
  if (arranged.query) call = call.query(arranged.query);
  if (arranged.body) call = call.send(arranged.body);
  return (await call).status;
}

describe('access matrix', () => {
  it('has exactly one fixture for every registered route', () => {
    const registered = listRoutes(t.app).map((route) => `${route.method} ${route.path}`);
    expect(fixtures.map((fixture) => fixture.route).sort()).toEqual(registered.sort());
  });

  it.each(fixtures)('$route', async (fixture) => {
    const actual: Partial<Record<Actor, number>> = {};
    for (const actor of ACTORS) actual[actor] = await statusFor(fixture, actor);
    expect(actual).toEqual(fixture.expected);
  });
});
