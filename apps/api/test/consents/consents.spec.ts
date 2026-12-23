import { randomUUID } from 'node:crypto';
import { type OnModuleInit, Injectable } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobRunner } from '../../src/core/jobs/job-runner.js';
import { ConsentEraser, type ErasureScope } from '../../src/core/registries/registries.js';
import { ConsentsService } from '../../src/features/consents/consents.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, fakeMail } from '../helpers/auth.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';

/** Stands in for the health package: erases allergies by the scope it is given. */
@Injectable()
class AllergyEraser implements OnModuleInit {
  constructor(private readonly eraser: ConsentEraser) {}

  onModuleInit(): void {
    const where = (scope: ErasureScope) => ({
      familyId: scope.familyId,
      ...('consentUserId' in scope && { consentUserId: scope.consentUserId }),
      ...(scope.createdBefore && { createdAt: { lt: scope.createdBefore } }),
    });
    this.eraser.register({
      kind: 'HEALTH_DATA',
      section: 'allergies',
      count: (db, scope) => db.allergy.count({ where: where(scope) }),
      erase: async (tx, scope) => (await tx.allergy.deleteMany({ where: where(scope) })).count,
    });
  }
}

let t: TestApp;
beforeAll(async () => {
  t = await startApp({ providers: [AllergyEraser] });
});
afterAll(() => t.close());

async function setup() {
  const family = await createKeyedFamily(t);
  const { familyId } = family;
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const second = await createPerson(t, { familyId, role: 'PARENT' });
  return { ...family, owner, second };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const grant = (familyId: string, who: Person, kind = 'HEALTH_DATA', textVersion = 'draft-1') =>
  request(t.server)
    .post(`/v1/families/${familyId}/consents`)
    .set(bearer(who.token))
    .send({ kind, textVersion, locale: 'uk' });

const withdraw = (familyId: string, who: Person, confirm?: boolean, kind = 'HEALTH_DATA') =>
  request(t.server)
    .post(`/v1/families/${familyId}/consents/${kind}/withdraw`)
    .set(bearer(who.token))
    .send(confirm === undefined ? {} : { confirm });

/** What a health route does: the consent check and the write in one transaction. */
function write({ familyId, childId }: Setup, who: Person, between?: () => Promise<void>) {
  return t.prisma.$transaction(async (tx) => {
    await t.app.get(ConsentsService).assertGranted(tx, familyId, who.userId, 'HEALTH_DATA');
    await between?.();
    await tx.allergy.create({
      data: {
        id: randomUUID(),
        familyId,
        childId,
        allergenEnc: new Uint8Array([1]),
        consentUserId: who.userId,
      },
    });
  });
}

const allergies = (familyId: string) =>
  t.prisma.allergy.findMany({ where: { familyId }, select: { consentUserId: true } });

describe('granting', () => {
  it('stores version, locale and time once per adult, family and kind', async () => {
    const { familyId, owner, second } = await setup();
    const [a, b] = await Promise.all([grant(familyId, owner), grant(familyId, owner)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body).toEqual(a.body);
    expect(a.body).toMatchObject({ textVersion: 'draft-1', locale: 'uk', withdrawnAt: null });
    await grant(familyId, owner, 'DOCUMENTS').expect(201);
    await grant(familyId, second).expect(201);

    const list = await request(t.server)
      .get(`/v1/families/${familyId}/consents`)
      .set(bearer(second.token))
      .expect(200);
    expect(list.body.consents).toHaveLength(3);
    const audit = await t.prisma.auditLog.findMany({ where: { familyId } });
    expect(audit.map((row) => row.action)).toEqual(Array(3).fill('CONSENT_GRANTED'));
  });

  it('refuses an unknown text version', async () => {
    const { familyId, owner } = await setup();
    const response = await grant(familyId, owner, 'HEALTH_DATA', 'draft-0').expect(400);
    expect(response.body.error.fields).toEqual([{ path: 'textVersion', code: 'invalid' }]);
  });

  it('lets nothing be written without it', async () => {
    const family = await setup();
    await grant(family.familyId, family.second).expect(201);
    await expect(write(family, family.owner)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(await allergies(family.familyId)).toEqual([]);
  });
});

describe('membership read at the time of the change', () => {
  const context = async (who: Person) => {
    const row = await t.prisma.membership.findUniqueOrThrow({ where: { id: who.membershipId } });
    return {
      id: row.id,
      familyId: row.familyId,
      role: row.role,
      isOwner: row.isOwner,
      version: row.version,
    };
  };
  const end = (who: Person) =>
    t.prisma.membership.update({
      where: { id: who.membershipId },
      data: { status: 'REMOVED', endedAt: new Date() },
    });

  it('refuses a grant or a withdrawal after the membership ended', async () => {
    const family = await setup();
    const { familyId, second } = family;
    await grant(familyId, second).expect(201);
    await write(family, second);
    const stale = await context(second);
    await end(second);
    const service = t.app.get(ConsentsService);
    const notFound = { code: 'NOT_FOUND' };
    await expect(service.withdraw(stale, second.userId, 'HEALTH_DATA', true)).rejects.toMatchObject(
      notFound,
    );
    await expect(
      service.grant(stale, second.userId, {
        kind: 'DOCUMENTS',
        textVersion: 'draft-1',
        locale: 'uk',
      }),
    ).rejects.toMatchObject(notFound);
    expect(await allergies(familyId)).toHaveLength(1);
    expect(await t.prisma.consent.count({ where: { familyId, withdrawnAt: null } })).toBe(1);
  });

  it('takes the erasure scope from the ownership at the time of the change', async () => {
    const family = await setup();
    const { familyId, owner, second } = family;
    for (const who of [owner, second]) {
      await grant(familyId, who).expect(201);
      await write(family, who);
    }
    const stale = await context(owner);
    await t.prisma.membership.update({
      where: { id: owner.membershipId },
      data: { isOwner: false },
    });
    await t.app.get(ConsentsService).withdraw(stale, owner.userId, 'HEALTH_DATA', true);
    expect(await allergies(familyId)).toEqual([{ consentUserId: second.userId }]);
  });
});

describe('withdrawing', () => {
  async function withData() {
    const family = await setup();
    for (const who of [family.owner, family.second]) {
      await grant(family.familyId, who).expect(201);
      await write(family, who);
    }
    return family;
  }

  it('first only counts, then lets a second parent erase what they created', async () => {
    const { familyId, owner, second } = await withData();
    const preview = await withdraw(familyId, second).expect(200);
    expect(preview.body).toEqual({ withdrawn: false, counts: { allergies: 1 } });
    expect(await allergies(familyId)).toHaveLength(2);

    const done = await withdraw(familyId, second, true).expect(200);
    expect(done.body).toEqual({ withdrawn: true, erasure: 'done', counts: { allergies: 1 } });
    expect(await allergies(familyId)).toEqual([{ consentUserId: owner.userId }]);
    await withdraw(familyId, second, true).expect(404);
    await withdraw(familyId, second).expect(404);
  });

  it('lets the owner erase the data of the whole family', async () => {
    const { familyId, owner } = await withData();
    const preview = await withdraw(familyId, owner, false).expect(200);
    expect(preview.body.counts).toEqual({ allergies: 2 });
    await withdraw(familyId, owner, true).expect(200);
    expect(await allergies(familyId)).toEqual([]);
  });

  it('keeps data when parsing consent is withdrawn', async () => {
    const { familyId, owner } = await withData();
    await grant(familyId, owner, 'DOCUMENT_PARSING').expect(201);
    const done = await withdraw(familyId, owner, true, 'DOCUMENT_PARSING').expect(200);
    expect(done.body).toEqual({ withdrawn: true, erasure: 'done', counts: {} });
    expect(await allergies(familyId)).toHaveLength(2);
  });

  it('tells the other parent in the app and by mail, and records it', async () => {
    const { familyId, owner, second } = await withData();
    await withdraw(familyId, second, true).expect(200);
    const notices = await t.prisma.notice.findMany({ where: { familyId } });
    expect(notices).toMatchObject([
      {
        userId: owner.userId,
        kind: 'consent.withdrawn',
        params: { userId: second.userId, consentKind: 'HEALTH_DATA', erasure: 'done' },
      },
    ]);
    await t.app.get(JobRunner).tick();
    const letters = fakeMail(t).messages.filter((m) => m.to === owner.email);
    expect(letters).toHaveLength(1);
    expect(letters[0]!.text).not.toContain('Test child');
    expect(fakeMail(t).messages.filter((m) => m.to === second.email)).toEqual([]);
    const audit = await t.prisma.auditLog.findMany({
      where: { familyId, action: 'CONSENT_WITHDRAWN' },
    });
    expect(audit).toMatchObject([
      { actorUserId: second.userId, metadata: { kind: 'HEALTH_DATA' } },
    ]);
  });

  it('waits for a write in progress and erases it too', async () => {
    const family = await setup();
    const { familyId, owner } = family;
    await grant(familyId, owner).expect(201);
    let withdrawal: request.Response | undefined;
    let pending: Promise<unknown> | undefined;
    await write(family, owner, async () => {
      pending = withdraw(familyId, owner, true).then((response) => (withdrawal = response));
      // The withdrawal is blocked on the consent row held by this transaction.
      await vi.waitFor(async () => {
        const [row] = await t.prisma.$queryRaw<{ blocked: bigint }[]>`
          SELECT count(*) AS blocked FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        expect(Number(row!.blocked)).toBeGreaterThan(0);
      });
      expect(withdrawal).toBeUndefined();
    });
    await pending;
    expect(withdrawal!.body).toEqual({
      withdrawn: true,
      erasure: 'done',
      counts: { allergies: 1 },
    });
    expect(await allergies(familyId)).toEqual([]);
    await expect(write(family, owner)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
  });

  it('delays erasing while the snapshot of a removed parent is built', async () => {
    const { familyId, owner, second } = await withData();
    const exportId = randomUUID();
    await t.prisma.exportRequest.create({
      data: { id: exportId, familyId, requestedBy: second.userId, reason: 'PARENT_REMOVED' },
    });
    const done = await withdraw(familyId, owner, true).expect(200);
    expect(done.body).toEqual({
      withdrawn: true,
      erasure: 'scheduled',
      counts: { allergies: 2 },
    });
    const [notice] = await t.prisma.notice.findMany({ where: { familyId } });
    expect(notice!.params).toMatchObject({ erasure: 'scheduled' });
    expect(await allergies(familyId)).toHaveLength(2);

    const runner = t.app.get(JobRunner);
    const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
    await runner.tick(inMinutes(6));
    expect(await allergies(familyId)).toHaveLength(2);
    await t.prisma.exportRequest.update({ where: { id: exportId }, data: { status: 'READY' } });
    await runner.tick(inMinutes(20));
    expect(await allergies(familyId)).toEqual([]);
  });
});
