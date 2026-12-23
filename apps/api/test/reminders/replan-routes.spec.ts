import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRoutes } from '../../src/core/authz/routes.js';
import { MOVES_REMINDERS } from '../../src/features/reminders/replan.interceptor.js';
import { startApp, type TestApp } from '../helpers/app.js';

/** Features whose writes can move a reminder. */
const FEATURES = ['visits', 'children', 'vaccinations', 'me', 'reminders'];
/** Writes of those features that leave every reminder where it is. */
const EXCLUDED = ['DELETE /me/sessions', 'DELETE /me/sessions/:sessionId'];

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

async function controllersOf(feature: string): Promise<string[]> {
  const directory = fileURLToPath(new URL(`../../src/features/${feature}/`, import.meta.url));
  const files = (await readdir(directory)).filter((name) => name.endsWith('.controller.ts'));
  const modules = await Promise.all(
    files.map((file) => import(`${directory}${file}`) as Promise<Record<string, unknown>>),
  );
  return modules.flatMap((module) => Object.keys(module));
}

describe('planning again after a change', () => {
  it('covers every write of the features that hold reminder data', async () => {
    const controllers = new Set((await Promise.all(FEATURES.map(controllersOf))).flat());
    const writes = listRoutes(t.app).filter(
      (route) => controllers.has(route.controller) && route.method !== 'GET',
    );
    // Guards against a lookup that silently finds nothing.
    expect(writes.length).toBeGreaterThan(12);
    const missed = writes
      .filter((route) => !MOVES_REMINDERS.test(`/v1${route.path}`))
      .map((route) => `${route.method} ${route.path}`);
    expect(missed.sort()).toEqual(EXCLUDED);
  });
});
