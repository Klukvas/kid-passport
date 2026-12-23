import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { later } from '../helpers/factories.js';
import { client, DAY, familyWorld, membership, startApp, type TestApp } from './world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const soon = () => new Date(Date.now() + 10 * DAY).toISOString();
const past = () => new Date(Date.now() - DAY).toISOString();

describe('members', () => {
  it('lists current members with names, without ended ones', async () => {
    const w = await familyWorld(t, { paid: true });
    await client(t, w.owner).patch(w.base, { displayName: 'Mum' }).expect(200);
    await client(t, w.owner).del(`${w.base}/members/${w.relative.membershipId}`).expect(204);
    await t.prisma.membership.update({
      where: { id: w.nanny.membershipId },
      data: { expiresAt: later(-1000) },
    });
    const { body } = await client(t, w.second).get(`${w.base}/members`).expect(200);
    const members = (body as { members: Record<string, unknown>[] }).members;
    expect(members.map((m) => [m.role, m.displayName, m.expired])).toEqual([
      ['PARENT', 'Mum', false],
      ['PARENT', null, false],
      ['NANNY', null, true],
    ]);
    expect(JSON.stringify(members)).not.toContain('@');
  });

  it('wants an end date for a nanny and a valid one for anyone', async () => {
    const w = await familyWorld(t, { paid: true });
    const owner = client(t, w.owner);
    const relative = `${w.base}/members/${w.relative.membershipId}`;
    const nanny = `${w.base}/members/${w.nanny.membershipId}`;
    const codeOf = async (call: PromiseLike<{ status: number; body: unknown }>) => {
      const { status, body } = await call;
      expect(status).toBe(400);
      return (body as { error: { fields: { code: string }[] } }).error.fields[0]!.code;
    };
    expect(await codeOf(owner.patch(relative, { role: 'NANNY' }))).toBe('required');
    expect(await codeOf(owner.patch(nanny, { accessExpiresAt: null }))).toBe('required');
    expect(await codeOf(owner.patch(nanny, { accessExpiresAt: past() }))).toBe('invalid_date');
    const parent = `${w.base}/members/${w.second.membershipId}`;
    expect(await codeOf(owner.patch(parent, { accessExpiresAt: soon() }))).toBe('invalid');
    await owner.patch(relative, { role: 'NANNY', accessExpiresAt: soon() }).expect(200);
  });

  it('takes effect from the next request and extends a passed term', async () => {
    const w = await familyWorld(t, { paid: true });
    await t.prisma.membership.update({
      where: { id: w.nanny.membershipId },
      data: { expiresAt: later(-1000) },
    });
    await client(t, w.nanny).get(w.base).expect(404);
    await client(t, w.owner)
      .patch(`${w.base}/members/${w.nanny.membershipId}`, { accessExpiresAt: soon() })
      .expect(200);
    await client(t, w.nanny).get(w.base).expect(200);
  });

  it('needs the family plan to give access, not to take it away', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const nanny = `${w.base}/members/${w.nanny.membershipId}`;
    const relative = `${w.base}/members/${w.relative.membershipId}`;
    await t.prisma.membership.update({
      where: { id: w.nanny.membershipId },
      data: { expiresAt: later(30 * DAY) },
    });
    await owner.patch(nanny, { accessExpiresAt: soon() }).expect(200);
    await owner.patch(nanny, { accessExpiresAt: new Date(Date.now() + 40 * DAY) }).expect(402);
    await owner.patch(relative, { role: 'NANNY', accessExpiresAt: soon() }).expect(402);
    await owner.del(relative).expect(204);
  });

  it('keeps the owner and the other parent under the owner only', async () => {
    const w = await familyWorld(t, { paid: true });
    const owner = `${w.base}/members/${w.owner.membershipId}`;
    const second = client(t, w.second);
    await second.del(owner).expect(403);
    await second.patch(owner, { role: 'RELATIVE' }).expect(403);
    await client(t, w.owner).del(owner).expect(403);
    await client(t, w.owner).post(`${w.base}/leave`).expect(403);
    await second.del(`${w.base}/members/${w.second.membershipId}`).expect(403);
    await second
      .patch(`${w.base}/members/${w.second.membershipId}`, { role: 'RELATIVE' })
      .expect(403);
  });

  it('allows no third parent by promotion', async () => {
    const w = await familyWorld(t, { paid: true });
    const { body } = await client(t, w.owner)
      .patch(`${w.base}/members/${w.relative.membershipId}`, { role: 'PARENT' })
      .expect(409);
    expect(body).toMatchObject({ error: { code: 'PARENT_LIMIT' } });
    expect((await membership(t, w.relative)).role).toBe('RELATIVE');
  });

  it('answers 404 for members of another family and ended ones', async () => {
    const w = await familyWorld(t, { paid: true });
    const other = await familyWorld(t);
    const owner = client(t, w.owner);
    await owner.del(`${w.base}/members/${other.relative.membershipId}`).expect(404);
    await owner.del(`${w.base}/members/${w.relative.membershipId}`).expect(204);
    await owner.del(`${w.base}/members/${w.relative.membershipId}`).expect(404);
    await owner.del(`${w.base}/members/not-an-id`).expect(400);
  });
});
