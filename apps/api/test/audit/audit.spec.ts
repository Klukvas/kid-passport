import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, familyWorld, startApp, type TestApp } from '../members/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

interface Page {
  entries: {
    id: string;
    action: string;
    actor: { displayName: string | null; membershipId: string | null } | null;
  }[];
  nextCursor: string | null;
}

describe('the activity log', () => {
  it('pages from the newest and names those who have left', async () => {
    const w = await familyWorld(t, { paid: true });
    await client(t, w.second).patch(w.base, { displayName: 'Dad' }).expect(200);
    await client(t, w.second).del(`${w.base}/members/${w.relative.membershipId}`).expect(200);
    await client(t, w.owner).del(`${w.base}/members/${w.second.membershipId}`).expect(200);
    await t.prisma.auditLog.createMany({
      data: Array.from({ length: 60 }, () => ({
        familyId: w.familyId,
        action: 'EMERGENCY_LINK_OPENED' as const,
        targetId: randomUUID(),
      })),
    });
    const read = async (query = '') =>
      (await client(t, w.owner).get(`${w.base}/audit${query}`).expect(200)).body as Page;
    const first = await read();
    expect(first.entries).toHaveLength(50);
    expect(first.entries[0]!.actor).toBeNull();
    const second = await read(`?cursor=${first.nextCursor}`);
    expect(second.nextCursor).toBeNull();
    const all = [...first.entries, ...second.entries];
    expect(all).toHaveLength(62);
    expect(new Set(all.map((e) => e.id)).size).toBe(62);
    expect(all.find((e) => e.action === 'MEMBER_REMOVED' && e.actor?.displayName)?.actor).toEqual({
      membershipId: w.second.membershipId,
      displayName: 'Dad',
      role: 'PARENT',
    });
  });

  it('shows nothing of another family and refuses odd cursors', async () => {
    const w = await familyWorld(t);
    const other = await familyWorld(t);
    await client(t, other.owner).del(other.child).expect(204);
    const { body } = await client(t, w.owner).get(`${w.base}/audit`).expect(200);
    expect(body).toEqual({ entries: [], nextCursor: null });
    for (const cursor of ['abc', '-1', '0', '1'.repeat(30), '1 OR 1=1']) {
      await client(t, w.owner)
        .get(`${w.base}/audit?cursor=${encodeURIComponent(cursor)}`)
        .expect(400);
    }
    await client(t, w.owner).get(`${w.base}/audit?cursor=1&cursor=2`).expect(400);
  });
});

it('leaves notices of a family being purged out of the inbox', async () => {
  const w = await familyWorld(t);
  await client(t, w.owner).del(w.child).expect(204);
  const inbox = async () =>
    ((await client(t, w.second).get('/v1/me/notices').expect(200)).body as { notices: object[] })
      .notices.length;
  expect(await inbox()).toBe(1);
  await t.prisma.family.update({ where: { id: w.familyId }, data: { status: 'PURGING' } });
  expect(await inbox()).toBe(0);
});
