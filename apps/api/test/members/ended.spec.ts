import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRoutes } from '../../src/core/authz/routes.js';
import { ConsentEraser, ConsentReassigner } from '../../src/core/registries/registries.js';
import { bearer, fakeMail, resetLimits } from '../helpers/auth.js';
import { seedVisit } from '../health/seed.js';
import {
  allergy,
  client,
  DAY,
  familyWorld,
  joinAs,
  membership,
  runJobs,
  startApp,
  type FamilyWorld,
  type TestApp,
} from './world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

/** The three ways a parent's role ends; the second parent is the one who loses it. */
const ENDINGS = {
  removal: (w: FamilyWorld, confirm: boolean) =>
    client(t, w.owner).del(
      `${w.base}/members/${w.second.membershipId}${confirm ? '?confirm=true' : ''}`,
    ),
  leaving: (w: FamilyWorld, confirm: boolean) =>
    client(t, w.second).post(`${w.base}/leave`, confirm ? { confirm } : {}),
  demotion: (w: FamilyWorld, confirm: boolean) =>
    client(t, w.owner).patch(`${w.base}/members/${w.second.membershipId}`, {
      role: 'RELATIVE',
      ...(confirm && { confirm }),
    }),
};
const succeeded = (response: { status: number }) => expect([200, 204]).toContain(response.status);

const notices = async (userId: string) =>
  (await t.prisma.notice.findMany({ where: { userId } })).map((notice) => notice.kind);

/** One record of every kind that stands under the second parent's consent. */
async function seedRecords(w: FamilyWorld) {
  await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
  await t.prisma.medication.create({
    data: {
      id: randomUUID(),
      familyId: w.familyId,
      childId: w.childId,
      nameEnc: new Uint8Array([1]),
      consentUserId: w.second.userId,
    },
  });
  await t.prisma.healthCondition.create({
    data: {
      id: randomUUID(),
      familyId: w.familyId,
      childId: w.childId,
      textEnc: new Uint8Array([1]),
      consentUserId: w.second.userId,
    },
  });
  await seedVisit(t, w, w.second.userId);
  await t.prisma.child.update({
    where: { id: w.childId },
    data: {
      bloodGroupEnc: new Uint8Array([1]),
      bloodConsentUserId: w.second.userId,
      bloodGroupSetAt: new Date(),
      notesEnc: new Uint8Array([1]),
      notesConsentUserId: w.second.userId,
      notesSetAt: new Date(),
    },
  });
}

async function recordOwners({ familyId }: FamilyWorld) {
  const where = { familyId };
  const rows = [
    ...(await t.prisma.allergy.findMany({ where })),
    ...(await t.prisma.medication.findMany({ where })),
    ...(await t.prisma.healthCondition.findMany({ where })),
    ...(await t.prisma.visit.findMany({ where })),
  ].map((row) => row.consentUserId);
  const children = await t.prisma.child.findMany({ where });
  for (const child of children) {
    if (child.bloodConsentUserId) rows.push(child.bloodConsentUserId);
    if (child.notesConsentUserId) rows.push(child.notesConsentUserId);
  }
  return rows;
}

const SECTIONS = {
  allergies: 1,
  medications: 1,
  conditions: 1,
  visits: 1,
  bloodGroup: 1,
  notes: 1,
};

const withdraw = (w: FamilyWorld, userId: string) =>
  t.prisma.consent.updateMany({
    where: { familyId: w.familyId, userId, kind: 'HEALTH_DATA' },
    data: { withdrawnAt: new Date() },
  });

it('has a reassigner for every eraser', () => {
  expect(t.app.get(ConsentReassigner).sections().sort()).toEqual(
    t.app.get(ConsentEraser).sections().sort(),
  );
});

describe.each(Object.entries(ENDINGS))('the %s of a parent', (_, end) => {
  it('revokes invitations and links, cancels transfers, keeps a snapshot request', async () => {
    const w = await familyWorld(t, { paid: true });
    await resetLimits(t);
    const link = await client(t, w.owner).post(`${w.child}/emergency-links`).expect(201);
    const invite = await client(t, w.owner)
      .post(`${w.base}/invites`, { role: 'RELATIVE' })
      .expect(201);
    await client(t, w.second)
      .post(`${w.base}/ownership-transfers`, { kind: 'RECOVERY' })
      .expect(201);
    const before = await membership(t, w.second);

    succeeded(await end(w, false));

    await request(t.server)
      .get(`/e/${(link.body as { token: string }).token}`)
      .expect(404);
    const row = await t.prisma.invite.findFirstOrThrow({ where: { familyId: w.familyId } });
    expect(row.revokedAt).not.toBeNull();
    await client(t, w.owner)
      .post('/v1/invites/preview', { token: (invite.body as { token: string }).token })
      .expect(404);
    const transfer = await t.prisma.ownershipTransfer.findFirstOrThrow({
      where: { familyId: w.familyId },
    });
    expect(transfer.status).toBe('CANCELED');

    const after = await membership(t, w.second);
    expect(after.version).toBe(before.version + 1);
    const days = (after.exportUntil!.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
    expect(
      await t.prisma.exportRequest.findMany({ where: { familyId: w.familyId } }),
    ).toMatchObject([{ reason: 'PARENT_REMOVED', status: 'QUEUED', requestedBy: w.second.userId }]);
    expect(await notices(w.owner.userId)).toEqual(
      expect.arrayContaining(['member.parentEnded', 'emergency.reissue']),
    );
    await runJobs(t);
    expect(fakeMail(t).messages.some((m) => m.to === w.owner.email)).toBe(true);
    expect(fakeMail(t).messages.some((m) => m.to === w.second.email)).toBe(true);
  });

  it('passes their records to the parent who holds the consent', async () => {
    const w = await familyWorld(t, { paid: true });
    await seedRecords(w);
    const preview = await client(t, w.owner)
      .get(`${w.base}/members/${w.second.membershipId}/removal-preview`)
      .expect(200);
    expect(preview.body).toEqual({ moved: SECTIONS, deleted: {} });

    succeeded(await end(w, false));
    expect(await recordOwners(w)).toEqual(Array(6).fill(w.owner.userId));
  });

  it('asks before deleting what nobody else covers, and waits for the snapshot', async () => {
    const w = await familyWorld(t, { paid: true });
    await seedRecords(w);
    await withdraw(w, w.owner.userId);
    const preview = await client(t, w.owner)
      .get(`${w.base}/members/${w.second.membershipId}/removal-preview`)
      .expect(200);
    expect(preview.body).toEqual({ moved: {}, deleted: SECTIONS });

    const refused = await end(w, false);
    expect(refused.status).toBe(409);
    expect((refused as { body: { error: object } }).body.error).toMatchObject({
      code: 'CONFLICT',
      fields: [{ path: 'confirm', code: 'required' }],
    });
    expect(await membership(t, w.second)).toMatchObject({ status: 'ACTIVE', role: 'PARENT' });
    expect(await t.prisma.exportRequest.count({ where: { familyId: w.familyId } })).toBe(0);

    succeeded(await end(w, true));
    await runJobs(t, 'members.erase-records');
    expect(await recordOwners(w)).toHaveLength(6);
    await t.prisma.exportRequest.updateMany({
      where: { familyId: w.familyId },
      data: { status: 'READY' },
    });
    await runJobs(t, 'members.erase-records');
    expect(await recordOwners(w)).toEqual([]);
  });
});

describe('the deferred erasure', () => {
  async function removedWithoutHeir() {
    const w = await familyWorld(t, { paid: true });
    await seedRecords(w);
    await withdraw(w, w.owner.userId);
    await ENDINGS.removal(w, true).expect(204);
    return w;
  }
  const ageJob = async (w: FamilyWorld, ms: number) => {
    const jobs = await t.prisma.job.findMany({
      where: { kind: 'members.erase-records', status: 'READY' },
    });
    for (const job of jobs) {
      const payload = job.payload as { familyId: string; endedAt: string };
      if (payload.familyId !== w.familyId) continue;
      const endedAt = new Date(Date.parse(payload.endedAt) - ms).toISOString();
      await t.prisma.job.update({
        where: { id: job.id },
        data: { payload: { ...payload, endedAt } },
      });
    }
    await t.prisma.allergy.updateMany({
      where: { familyId: w.familyId },
      data: { createdAt: new Date(Date.now() - ms - 60_000) },
    });
  };

  it('does not wait for a snapshot longer than a day', async () => {
    const w = await removedWithoutHeir();
    await ageJob(w, DAY + 60_000);
    await runJobs(t, 'members.erase-records');
    expect(await t.prisma.allergy.count({ where: { familyId: w.familyId } })).toBe(0);
  });

  it('keeps the records of a parent who came back', async () => {
    const w = await removedWithoutHeir();
    await joinAs(t, w, { role: 'PARENT' }, w.second);
    await ageJob(w, DAY + 60_000);
    await runJobs(t, 'members.erase-records');
    expect(await recordOwners(w)).toHaveLength(6);
  });

  it('keeps rows condemned by a withdrawal under their author', async () => {
    const w = await familyWorld(t, { paid: true });
    await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
    // The second parent withdraws while a snapshot is pending, then consents again.
    await t.prisma.exportRequest.create({
      data: {
        id: randomUUID(),
        familyId: w.familyId,
        requestedBy: randomUUID(),
        reason: 'PARENT_REMOVED',
      },
    });
    await client(t, w.second)
      .post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true })
      .expect(200);
    await client(t, w.second)
      .post(`${w.base}/consents`, { kind: 'HEALTH_DATA', textVersion: 'draft-1', locale: 'uk' })
      .expect(201);
    const newer = allergy(w, w.second.userId, new Date(Date.now() + 1000));
    await t.prisma.allergy.create({ data: newer });

    await ENDINGS.removal(w, false).expect(204);
    const rows = await t.prisma.allergy.findMany({
      where: { familyId: w.familyId },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((row) => row.consentUserId)).toEqual([w.second.userId, w.owner.userId]);
  });
});

it('shuts a removed person out of every family route on the next request', async () => {
  const w = await familyWorld(t, { paid: true });
  await ENDINGS.removal(w, false).expect(204);
  const routes = listRoutes(t.app).filter((route) => route.path.includes(':familyId'));
  expect(routes.length).toBeGreaterThan(40);
  const id = randomUUID();
  for (const route of routes) {
    const path = route.path
      .replace(':familyId', w.familyId)
      .replace(':childId', w.childId)
      .replace(':kind', 'HEALTH_DATA')
      .replace(/:\w+/g, id);
    const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    const response = await request(t.server)[method](`/v1${path}`).set(bearer(w.second.token));
    expect(response.status, `${route.method} ${route.path}`).toBe(404);
    expect(response.headers['x-kp-access']).toBe('none');
  }
});

it('never lowers the version of a membership', async () => {
  const w = await familyWorld(t, { paid: true });
  const path = `${w.base}/members/${w.relative.membershipId}`;
  const owner = client(t, w.owner);
  const access = async () =>
    (await client(t, w.relative).get('/v1/me')).headers['x-kp-access'] as string;

  expect(await access()).toBe(`${w.familyId}:1:RELATIVE`);
  const until = new Date(Date.now() + DAY).toISOString();
  await owner.patch(path, { accessExpiresAt: until }).expect(200);
  await owner.patch(path, { role: 'NANNY' }).expect(200);
  expect(await access()).toBe(`${w.familyId}:3:NANNY`);
  await owner.del(path).expect(204);
  expect(await access()).toBe('none');
  await joinAs(t, w, { role: 'RELATIVE' }, w.relative);
  expect(await access()).toBe(`${w.familyId}:5:RELATIVE`);
  expect(await t.prisma.membership.count({ where: { userId: w.relative.userId } })).toBe(1);
});
