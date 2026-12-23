import request from 'supertest';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { later } from '../helpers/factories.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';
import { grantHealth } from './seed.js';

export { startApp, type TestApp, type Person };

/** A family with two parents who consented, a relative and a nanny. */
export async function familyWorld(t: TestApp, { paid = false } = {}) {
  const family = await createKeyedFamily(t);
  const { familyId, childId } = family;
  if (paid) {
    await t.prisma.familyEntitlement.create({
      data: { familyId, planKey: 'family', accessUntil: later() },
    });
  }
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const second = await createPerson(t, { familyId, role: 'PARENT' });
  const relative = await createPerson(t, { familyId, role: 'RELATIVE' });
  const nanny = await createPerson(t, { familyId, role: 'NANNY' });
  await grantHealth(t, familyId, owner.userId);
  await grantHealth(t, familyId, second.userId);
  const base = `/v1/families/${familyId}`;
  return {
    ...family,
    owner,
    second,
    relative,
    nanny,
    base,
    child: `${base}/children/${childId}`,
  };
}
export type FamilyWorld = Awaited<ReturnType<typeof familyWorld>>;

export function client(t: TestApp, who: Person) {
  const auth = bearer(who.token);
  return {
    get: (path: string) => request(t.server).get(path).set(auth),
    post: (path: string, body: object = {}) => request(t.server).post(path).set(auth).send(body),
    put: (path: string, body: object = {}) => request(t.server).put(path).set(auth).send(body),
    patch: (path: string, body: object = {}) => request(t.server).patch(path).set(auth).send(body),
    del: (path: string) => request(t.server).delete(path).set(auth),
  };
}

/** Every value of every column of every table that contains one of the words. */
export async function plaintextHits(t: TestApp, words: string[]): Promise<string[]> {
  const tables = await t.prisma.$queryRaw<{ name: string }[]>`
    SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`;
  const hits: string[] = [];
  for (const { name } of tables) {
    const rows = await t.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT * FROM "${name}"`,
    );
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        const bytes =
          value instanceof Uint8Array
            ? Buffer.from(value)
            : Buffer.from(
                JSON.stringify(value, (_, v: unknown) =>
                  typeof v === 'bigint' ? v.toString() : v,
                ) ?? '',
              );
        for (const word of words) {
          if (bytes.includes(word)) hits.push(`${name}.${column}: ${word}`);
        }
      }
    }
  }
  return hits;
}
