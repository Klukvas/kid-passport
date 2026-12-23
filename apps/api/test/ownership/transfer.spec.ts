import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnershipService } from '../../src/features/ownership/ownership.service.js';
import { fakeMail, resetLimits } from '../helpers/auth.js';
import { createKeyedFamily, createPerson } from '../helpers/family.js';
import { openBlocker } from '../health/block.js';
import {
  allergy,
  client,
  DAY,
  familyWorld,
  membership,
  runJobs,
  startApp,
  type FamilyWorld,
  type TestApp,
} from '../members/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));

const transfers = (w: FamilyWorld) => `${w.base}/ownership-transfers`;
/** Asks to take over; the first letter leaves at once, without it nothing would ever move. */
async function recover(w: FamilyWorld) {
  const { body } = await client(t, w.second).post(transfers(w), { kind: 'RECOVERY' }).expect(201);
  await runJobs(t);
  return body as { id: string; effectiveAt: string };
}
const due = () => t.app.get(OwnershipService).due();
const row = (id: string) => t.prisma.ownershipTransfer.findUniqueOrThrow({ where: { id } });
const owners = async ({ familyId }: { familyId: string }) =>
  (await t.prisma.membership.findMany({ where: { familyId, isOwner: true } })).map((m) => m.userId);

/** Moves a request `days` into the past. */
async function age(id: string, days: number) {
  const { createdAt, effectiveAt, resolvedAt } = await row(id);
  const back = (at: Date) => new Date(at.getTime() - days * DAY);
  await t.prisma.ownershipTransfer.update({
    where: { id },
    data: {
      createdAt: back(createdAt),
      effectiveAt: back(effectiveAt),
      resolvedAt: resolvedAt && back(resolvedAt),
    },
  });
  const accepted = await t.prisma.job.findMany({
    where: {
      kind: 'ownership.letter-accepted',
      payload: { path: ['transferId'], equals: id },
    },
  });
  for (const job of accepted) {
    await t.prisma.job.update({
      where: { id: job.id },
      data: { finishedAt: back(job.finishedAt!) },
    });
  }
}

const letters = (email: string) =>
  fakeMail(t).messages.filter((m) => m.to === email && m.text.includes('/object/'));
const linkToken = (email: string) => /\/object\/([\w-]+)/.exec(letters(email)[0]!.text)![1]!;
const objectByToken = (token: unknown) =>
  request(t.server).post('/v1/ownership-transfers/object-by-token').send({ token });

describe('direct transfer', () => {
  it('moves ownership at once and bumps both versions', async () => {
    const w = await familyWorld(t);
    const { body } = await client(t, w.owner)
      .post(transfers(w), { kind: 'DIRECT', toMembershipId: w.second.membershipId })
      .expect(201);
    expect(body).toMatchObject({ kind: 'DIRECT', status: 'COMPLETED' });
    expect(await owners(w)).toEqual([w.second.userId]);
    expect((await membership(t, w.owner)).version).toBe(2);
    expect((await membership(t, w.second)).version).toBe(2);
  });

  it('is for the owner, to the other parent who owns no other family', async () => {
    const w = await familyWorld(t);
    const direct = (who: FamilyWorld['owner'], to: string) =>
      client(t, who).post(transfers(w), { kind: 'DIRECT', toMembershipId: to });
    await direct(w.second, w.owner.membershipId!).expect(403);
    await direct(w.owner, w.relative.membershipId!).expect(404);
    await direct(w.owner, w.owner.membershipId!).expect(409);
    const other = await createKeyedFamily(t);
    await t.prisma.membership.create({
      data: {
        id: crypto.randomUUID(),
        familyId: other.familyId,
        userId: w.second.userId,
        role: 'PARENT',
        isOwner: true,
      },
    });
    const { body } = await direct(w.owner, w.second.membershipId!).expect(409);
    // Nothing about why: that the person owns a family elsewhere is theirs to know.
    expect(body).toMatchObject({ error: { code: 'CONFLICT' } });
    expect(body).not.toHaveProperty('error.fields');
    await client(t, w.second).post(transfers(w), { kind: 'RECOVERY' }).expect(409);
    expect(await owners(w)).toEqual([w.owner.userId]);
  });
});

describe('recovery', () => {
  it('writes on day 0, 7 and 13 and moves ownership after 14 days', async () => {
    const w = await familyWorld(t);
    const { id, effectiveAt } = await recover(w);
    expect((Date.parse(effectiveAt) - Date.now()) / DAY).toBeCloseTo(14, 2);
    const run = async () => {
      await due();
      await runJobs(t);
    };
    await run();
    expect(letters(w.owner.email)).toHaveLength(1);
    await age(id, 6.9);
    await run();
    expect(letters(w.owner.email)).toHaveLength(1);
    await age(id, 0.2);
    await run();
    await run();
    expect(letters(w.owner.email)).toHaveLength(2);
    await age(id, 6);
    await run();
    expect(letters(w.owner.email)).toHaveLength(3);
    expect(await owners(w)).toEqual([w.owner.userId]);
    await age(id, 1);
    await run();
    await run();
    expect(await owners(w)).toEqual([w.second.userId]);
    expect((await row(id)).status).toBe('COMPLETED');
    expect(
      await t.prisma.auditLog.count({
        where: { familyId: w.familyId, action: 'OWNERSHIP_TRANSFERRED' },
      }),
    ).toBe(1);
    expect(letters(w.second.email)).toHaveLength(0);
  });

  it('happens on a late run after downtime', async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await age(id, 40);
    await due();
    expect(await owners(w)).toEqual([w.second.userId]);
  });

  it('never happens after an objection from the app', async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await client(t, w.second)
      .post(`${transfers(w)}/${id}/object`)
      .expect(403);
    await client(t, w.owner)
      .post(`${transfers(w)}/${id}/object`)
      .expect(200);
    await client(t, w.owner)
      .post(`${transfers(w)}/${id}/object`)
      .expect(409);
    await age(id, 20);
    await due();
    expect(await owners(w)).toEqual([w.owner.userId]);
  });

  it('is stopped by the link in a letter, once, without signing in', async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await runJobs(t);
    const token = linkToken(w.owner.email);
    await request(t.server).get(`/v1/ownership-transfers/object-by-token`).expect(404);
    await objectByToken(token).expect(200);
    await objectByToken(token).expect(404);
    expect((await row(id)).status).toBe('OBJECTED');
    const stored = await t.prisma.job.findMany();
    expect(JSON.stringify(stored.map((job) => job.payload))).not.toContain(token);
  });

  it('refuses hostile tokens and limits guesses', async () => {
    for (const token of [undefined, 1, 'x', 'A'.repeat(5000), "';--", ['A'.repeat(43)]]) {
      await objectByToken(token).expect(400);
    }
    await resetLimits(t);
    for (let i = 0; i < 30; i += 1) await objectByToken('A'.repeat(43)).expect(404);
    await objectByToken('A'.repeat(43)).expect(429);
  });

  it('can be cancelled by the one who asked', async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await client(t, w.second).post(transfers(w), { kind: 'RECOVERY' }).expect(409);
    await client(t, w.owner)
      .post(`${transfers(w)}/${id}/cancel`)
      .expect(403);
    await client(t, w.second)
      .post(`${transfers(w)}/${id}/cancel`)
      .expect(200);
    await age(id, 20);
    await due();
    expect(await owners(w)).toEqual([w.owner.userId]);
    await recover(w);
  });

  it('waits 90 days after an objection', async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await client(t, w.owner)
      .post(`${transfers(w)}/${id}/object`)
      .expect(200);
    await age(id, 89);
    await client(t, w.second).post(transfers(w), { kind: 'RECOVERY' }).expect(409);
    const { body } = await client(t, w.second).get(transfers(w)).expect(200);
    expect((body as { recoveryBlockedUntil: string }).recoveryBlockedUntil).toBeTruthy();
    await age(id, 2);
    await recover(w);
  });

  it('protects the former owner for 30 days', async () => {
    const w = await familyWorld(t, { paid: true });
    const { id } = await recover(w);
    await age(id, 15);
    await due();
    const former = `${w.base}/members/${w.owner.membershipId}`;
    const newOwner = client(t, w.second);
    await age(id, 29);
    await newOwner.del(former).expect(403);
    await newOwner.patch(former, { role: 'RELATIVE' }).expect(403);
    await age(id, 2);
    await newOwner.del(former).expect(200);
  });
});

describe('the notice before a recovery', () => {
  it('moves nothing until a letter was accepted a week before, and writes again', async () => {
    const w = await familyWorld(t);
    const send = vi.spyOn(fakeMail(t), 'send').mockRejectedValue(new Error('provider down'));
    const { id } = await recover(w);
    await age(id, 20);
    await due();
    expect(await owners(w)).toEqual([w.owner.userId]);
    expect((await row(id)).status).toBe('PENDING');
    send.mockRestore();

    // The job that failed is still waiting: nothing new is queued beside it.
    await runJobs(t, 'mail.ownership-request');
    expect(letters(w.owner.email)).toHaveLength(1);
    const { effectiveAt } = await row(id);
    expect((effectiveAt.getTime() - Date.now()) / DAY).toBeCloseTo(7, 2);
    await due();
    expect(await owners(w)).toEqual([w.owner.userId]);

    await age(id, 7.1);
    await due();
    expect(await owners(w)).toEqual([w.second.userId]);
  });

  it('writes again when every attempt to send has given up', async () => {
    const w = await familyWorld(t);
    const send = vi.spyOn(fakeMail(t), 'send').mockRejectedValue(new Error('provider down'));
    const { id } = await recover(w);
    await t.prisma.job.updateMany({
      where: { kind: 'mail.ownership-request', payload: { path: ['transferId'], equals: id } },
      data: { status: 'DEAD' },
    });
    send.mockRestore();
    await age(id, 15);
    await due();
    await runJobs(t);
    expect(letters(w.owner.email)).toHaveLength(1);
    expect((await row(id)).status).toBe('PENDING');
  });
});

describe('after a recovery', () => {
  it('gives the former owner a snapshot before the new one erases anything', async () => {
    const w = await familyWorld(t);
    await t.prisma.allergy.create({ data: allergy(w, w.owner.userId) });
    const { id } = await recover(w);
    await age(id, 15);
    await due();

    const { body } = await client(t, w.second)
      .post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true })
      .expect(200);
    expect(body).toMatchObject({ withdrawn: true, erasure: 'scheduled' });
    expect(await t.prisma.allergy.count({ where: { familyId: w.familyId } })).toBe(1);
    expect(
      await t.prisma.exportRequest.findMany({ where: { familyId: w.familyId } }),
    ).toMatchObject([{ requestedBy: w.owner.userId, reason: 'PARENT_REMOVED' }]);
    expect((await membership(t, w.owner)).exportUntil).not.toBeNull();
    expect(
      await t.prisma.notice.count({
        where: { userId: w.owner.userId, kind: 'ownership.snapshot' },
      }),
    ).toBe(1);

    await t.prisma.exportRequest.updateMany({
      where: { familyId: w.familyId },
      data: { status: 'READY' },
    });
    await runJobs(t, 'consents.erase');
    expect(await t.prisma.allergy.count({ where: { familyId: w.familyId } })).toBe(0);
  });
});

describe('races', () => {
  /** The first call queues on the family row before the second is sent. */
  async function inOrder(
    familyId: string,
    first: () => PromiseLike<unknown>,
    second: () => PromiseLike<unknown>,
  ) {
    const blocker = await openBlocker(t);
    try {
      await blocker.query('SELECT id FROM families WHERE id = $1 FOR UPDATE', [familyId]);
      const a = Promise.resolve(first());
      await blocker.waitForWaiter(a);
      const b = Promise.resolve(second());
      // The second may wait for the user row instead; either way it is queued behind.
      await new Promise((resolve) => setTimeout(resolve, 200));
      await blocker.commit();
      return await Promise.all([a, b]);
    } finally {
      await blocker.close();
    }
  }

  const ready = async () => {
    const w = await familyWorld(t);
    const { id } = await recover(w);
    await age(id, 15);
    return { w, id };
  };

  it('an objection that got there first wins over the due transfer', async () => {
    const { w, id } = await ready();
    await inOrder(w.familyId, () => client(t, w.owner).post(`${transfers(w)}/${id}/object`), due);
    expect((await row(id)).status).toBe('OBJECTED');
    expect(await owners(w)).toEqual([w.owner.userId]);
  });

  it('an objection that came after the transfer is refused', async () => {
    const { w, id } = await ready();
    const [, response] = await inOrder(w.familyId, due, () =>
      client(t, w.owner).post(`${transfers(w)}/${id}/object`),
    );
    expect((response as { status: number }).status).toBe(403);
    expect(await owners(w)).toEqual([w.second.userId]);
  });

  it('a removal that got there first cancels the transfer', async () => {
    const { w, id } = await ready();
    await inOrder(
      w.familyId,
      () => client(t, w.owner).del(`${w.base}/members/${w.second.membershipId}`),
      due,
    );
    expect((await row(id)).status).toBe('CANCELED');
    expect(await owners(w)).toEqual([w.owner.userId]);
  });

  it('gives one person only one of two families', async () => {
    const families = [await familyWorld(t), await familyWorld(t)];
    const person = await createPerson(t);
    const ids: string[] = [];
    for (const w of families) {
      await t.prisma.membership.update({
        where: { id: w.second.membershipId },
        data: { userId: person.userId },
      });
      const { body } = await client(t, person).post(transfers(w), { kind: 'RECOVERY' }).expect(201);
      ids.push((body as { id: string }).id);
    }
    await runJobs(t);
    for (const id of ids) await age(id, 15);
    await Promise.all([due(), due()]);
    const statuses = await Promise.all(ids.map(async (id) => (await row(id)).status));
    expect(statuses.sort()).toEqual(['CANCELED', 'COMPLETED']);
    expect(
      await t.prisma.membership.count({ where: { userId: person.userId, isOwner: true } }),
    ).toBe(1);
  });
});
