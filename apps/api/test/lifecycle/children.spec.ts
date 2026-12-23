import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LifecycleService } from '../../src/features/child-lifecycle/lifecycle.service.js';
import { fakeMail } from '../helpers/auth.js';
import { createChild } from '../helpers/factories.js';
import { client, DAY, familyWorld, runJobs, startApp, type TestApp } from '../members/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());
afterEach(() => vi.useRealTimers());

const child = (id: string) => t.prisma.child.findUniqueOrThrow({ where: { id } });
const noticeKinds = async (userId: string) =>
  (await t.prisma.notice.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map(
    (n) => n.kind,
  );

describe('deleting a child', () => {
  it('hides it, tells the other parent and restores it within 30 days', async () => {
    const w = await familyWorld(t);
    const link = await client(t, w.owner).post(`${w.child}/emergency-links`).expect(201);
    const page = `/e/${(link.body as { token: string }).token}`;
    await client(t, w.second).del(w.child).expect(204);
    await client(t, w.owner).get(w.child).expect(404);
    await client(t, w.second).del(w.child).expect(404);
    await request(t.server).get(page).expect(404);
    const listed = await client(t, w.owner).get(`${w.base}/children/deleted`).expect(200);
    expect(listed.body).toMatchObject({ children: [{ id: w.childId, firstName: 'Test child' }] });
    expect(await noticeKinds(w.owner.userId)).toEqual(['child.deleted']);
    expect(await noticeKinds(w.second.userId)).toEqual([]);

    const restored = await client(t, w.owner).post(`${w.child}/restore`).expect(200);
    expect(restored.body).toEqual({ id: w.childId, status: 'ACTIVE', writable: true });
    await client(t, w.owner).get(w.child).expect(200);
    await request(t.server).get(page).expect(200);
    await client(t, w.owner).post(`${w.child}/restore`).expect(409);
  });

  it('cannot be undone after 30 days', async () => {
    const w = await familyWorld(t);
    await client(t, w.owner).del(w.child).expect(204);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { deletionRequestedAt: new Date(Date.now() - 30 * DAY - 1000) },
    });
    await client(t, w.owner).post(`${w.child}/restore`).expect(404);
    const listed = await client(t, w.owner).get(`${w.base}/children/deleted`).expect(200);
    expect(listed.body).toEqual({ children: [] });
  });

  it('restores over the plan limit as read-only', async () => {
    const w = await familyWorld(t);
    await client(t, w.owner).del(w.child).expect(204);
    await createChild(t.prisma, w.familyId);
    await t.prisma.family.update({
      where: { id: w.familyId },
      data: {
        activeChildId: (await t.prisma.child.findFirstOrThrow({
          where: { familyId: w.familyId, status: 'ACTIVE' },
        }))!.id,
      },
    });
    const { body } = await client(t, w.owner).post(`${w.child}/restore`).expect(200);
    expect(body).toMatchObject({ status: 'ACTIVE', writable: false });
  });

  it('archives a grown-up, keeps it readable and brings it back archived', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { birthDate: new Date('2000-01-01') },
    });
    await client(t, w.owner).post(`${w.child}/archive`).expect(200);
    await client(t, w.owner).post(`${w.child}/archive`).expect(200);
    await client(t, w.owner).get(w.child).expect(200);
    await client(t, w.owner).patch(w.child, { firstName: 'x' }).expect(402);
    expect(await noticeKinds(w.second.userId)).toEqual(['child.archived']);
    await client(t, w.owner).del(w.child).expect(204);
    await client(t, w.owner).post(`${w.child}/restore`).expect(200);
    expect((await child(w.childId)).status).toBe('ARCHIVED');
  });
});

describe('archiving', () => {
  const born = (childId: string, date: string) =>
    t.prisma.child.update({ where: { id: childId }, data: { birthDate: new Date(date) } });

  it('is only for a grown-up child, and can be undone within the plan', async () => {
    const w = await familyWorld(t);
    await born(w.childId, '2020-01-01');
    await client(t, w.owner).post(`${w.child}/archive`).expect(409);
    await born(w.childId, '2000-01-01');
    await client(t, w.owner).post(`${w.child}/archive`).expect(200);
    const back = await client(t, w.owner).post(`${w.child}/restore`).expect(200);
    expect(back.body).toEqual({ id: w.childId, status: 'ACTIVE', writable: true });

    await client(t, w.owner).post(`${w.child}/archive`).expect(200);
    await createChild(t.prisma, w.familyId);
    await client(t, w.owner).post(`${w.child}/restore`).expect(402);
    expect((await child(w.childId)).status).toBe('ARCHIVED');
  });
});

describe('the active child of a free family', () => {
  it('cannot be switched by deleting and restoring', async () => {
    const w = await familyWorld(t);
    const other = await createChild(t.prisma, w.familyId);
    const path = `${w.base}/children/${other}`;
    // The first switch is free: deleting the active child hands the slot over.
    await client(t, w.owner).del(w.child).expect(204);
    const restored = await client(t, w.owner).post(`${w.child}/restore`).expect(200);
    expect(restored.body).toMatchObject({ writable: false });
    await client(t, w.owner).patch(path, { firstName: 'B' }).expect(200);

    // The next one is not allowed yet: the deleted child keeps the slot.
    await client(t, w.owner).del(path).expect(204);
    await client(t, w.owner).patch(w.child, { firstName: 'A' }).expect(402);
    const back = await client(t, w.owner).post(`${path}/restore`).expect(200);
    expect(back.body).toMatchObject({ writable: true });
  });
});

describe('coming of age', () => {
  const run = async (at: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(at));
    await t.app.get(LifecycleService).comingOfAge();
    vi.useRealTimers();
  };

  it('tells parents 30 days before and on the day, 29 February on the 28th', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { birthDate: new Date('2012-02-29') },
    });
    const mine = async () => noticeKinds(w.second.userId);
    // Adult on 28 February 2030.
    await run('2030-01-28T12:00:00Z');
    expect(await mine()).toEqual([]);
    await run('2030-01-29T12:00:00Z');
    await run('2030-02-10T12:00:00Z');
    expect(await mine()).toEqual(['child.adultSoon']);
    await run('2030-02-28T12:00:00Z');
    await run('2030-03-05T12:00:00Z');
    expect(await mine()).toEqual(['child.adultSoon', 'child.adult']);
    expect((await child(w.childId)).adultNoticeAt).not.toBeNull();
    expect(await noticeKinds(w.relative.userId)).toEqual([]);
  });

  it('names the date in the letter sent ahead', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { birthDate: new Date('2012-03-15') },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-01T12:00:00Z'));
    await t.app.get(LifecycleService).comingOfAge();
    await runJobs(t);
    vi.useRealTimers();
    const letter = fakeMail(t).messages.find((m) => m.to === w.second.email);
    expect(letter?.text).toContain('15 березня 2030 р. один');
    expect(letter?.text).not.toContain('30 днів');
  });

  it('catches up with one notice after a long break', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { birthDate: new Date('2012-05-10') },
    });
    await run('2031-01-01T12:00:00Z');
    expect(await noticeKinds(w.owner.userId)).toEqual(['child.adult']);
  });
});
