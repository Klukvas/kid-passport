import { randomUUID } from 'node:crypto';
import { LOCALES, resources } from '@kp/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobRunner, LEASE_MS } from '../../src/core/jobs/job-runner.js';
import { FakePush, PUSH, type PushTicket } from '../../src/core/providers/push.js';
import { ChildPurger } from '../../src/core/registries/registries.js';
import { ReminderJobs } from '../../src/features/reminders/reminder-jobs.js';
import { RemindersService } from '../../src/features/reminders/reminders.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
import { later } from '../helpers/factories.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';
import { grantHealth } from '../health/seed.js';

let t: TestApp;
let reminders: ReminderJobs;
let push: FakePush;
let runner: JobRunner;

beforeAll(async () => {
  t = await startApp();
  reminders = t.app.get(ReminderJobs);
  push = t.app.get<FakePush>(PUSH);
  runner = t.app.get(JobRunner);
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.prisma.family.deleteMany();
  await t.prisma.job.deleteMany();
  await resetLimits(t);
  push.sent.length = 0;
  push.unregistered.clear();
  vi.restoreAllMocks();
});

const at = (iso: string) => new Date(iso);
const day = (date: string) => new Date(`${date}T00:00:00Z`);

async function family() {
  const { familyId, childId } = await createKeyedFamily(t);
  const owner = await member(familyId, 'PARENT', 'Europe/Kyiv', { isOwner: true });
  return { familyId, childId, owner };
}

async function member(
  familyId: string,
  role: 'PARENT' | 'RELATIVE' | 'NANNY',
  timezone: string,
  { isOwner = false, locale = 'uk' as 'uk' | 'pl' | 'en' } = {},
) {
  const person = await createPerson(t, { familyId, role, isOwner });
  await t.prisma.user.update({ where: { id: person.userId }, data: { timezone, locale } });
  await device(person);
  return person;
}

async function device({ userId, sessionId }: Person) {
  const token = `ExponentPushToken[${randomUUID()}]`;
  await t.prisma.device.create({
    data: { id: randomUUID(), userId, sessionId, platform: 'ios', expoPushToken: token },
  });
  // The session of the factory lasts an hour of real time; the tests run at other dates.
  await t.prisma.session.update({
    where: { id: sessionId },
    data: { expiresAt: at('2040-01-01T00:00:00Z') },
  });
  return token;
}

async function visit(
  w: { familyId: string; childId: string; owner: Person },
  visitOn: string,
  extra: { visitTime?: string; nextVisitOn?: string } = {},
) {
  const id = randomUUID();
  await t.prisma.visit.create({
    data: {
      id,
      familyId: w.familyId,
      childId: w.childId,
      consentUserId: w.owner.userId,
      visitOn: day(visitOn),
      visitTime: extra.visitTime,
      nextVisitOn: extra.nextVisitOn ? day(extra.nextVisitOn) : null,
    },
  });
  return id;
}

const planned = async () =>
  (await t.prisma.job.findMany({ where: { kind: 'reminders.send' }, orderBy: { runAt: 'asc' } }))
    .filter((j) => j.status === 'READY')
    .map((j) => ({
      ...(j.payload as { familyId: string; userId: string; occurrence: string }),
      runAt: j.runAt.toISOString(),
    }));

/** Runs the planned sends that are due at the moment, as the runner would. */
async function sendDue(now: Date) {
  for (const job of await planned()) {
    if (new Date(job.runAt) <= now) await reminders.send(job, now).catch(() => undefined);
  }
}

const deliveries = () => t.prisma.reminderDelivery.findMany({ orderBy: { createdAt: 'asc' } });

describe('moments', () => {
  it("are taken in each recipient's own zone", async () => {
    const w = await family();
    const inWarsaw = await member(w.familyId, 'PARENT', 'Europe/Warsaw');
    const id = await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect(await planned()).toEqual([
      expect.objectContaining({
        userId: w.owner.userId,
        occurrence: `visit:${id}:2027-03-10`,
        runAt: '2027-03-09T07:00:00.000Z',
      }),
      expect.objectContaining({ userId: inWarsaw.userId, runAt: '2027-03-09T08:00:00.000Z' }),
    ]);
    await sendDue(at('2027-03-09T07:00:05Z'));
    expect(push.sent).toHaveLength(1);
    await sendDue(at('2027-03-09T08:00:05Z'));
    expect(push.sent).toHaveLength(2);
  });

  it.each([
    // 03:30 does not exist on 28 March 2027 and happens twice on 31 October 2027 in Kyiv.
    ['2027-03-29', '2027-03-27T12:00:00Z', '2027-03-28T01:30:00.000Z'],
    ['2027-11-01', '2027-10-30T12:00:00Z', '2027-10-31T00:30:00.000Z'],
  ])('handle a clock change before %s', async (visitOn, now, expected) => {
    const w = await family();
    await t.prisma.user.update({ where: { id: w.owner.userId }, data: { reminderTime: '03:30' } });
    await visit(w, visitOn);
    await reminders.plan({}, at(now));
    expect((await planned()).map((j) => j.runAt)).toEqual([expected]);
  });

  it('send late but never after the event', async () => {
    const w = await family();
    await visit(w, '2027-03-10', { visitTime: '15:00' });
    // Planned long after the moment: still ahead of the visit.
    await reminders.plan({}, at('2027-03-10T12:00:00Z'));
    expect((await planned()).map((j) => j.runAt)).toEqual(['2027-03-10T12:00:00.000Z']);
    await sendDue(at('2027-03-10T13:00:00Z'));
    expect(push.sent).toHaveLength(0);
    expect(await deliveries()).toEqual([]);
    await sendDue(at('2027-03-10T12:59:00Z'));
    expect(push.sent).toHaveLength(1);
  });

  it('cover the next visit unless it was entered as a visit', async () => {
    const w = await family();
    const id = await visit(w, '2027-01-10', { nextVisitOn: '2027-03-10' });
    await reminders.plan({}, at('2027-03-09T06:00:00Z'));
    expect((await planned()).map((j) => j.occurrence)).toEqual([`next-visit:${id}:2027-03-10`]);
    await t.prisma.job.deleteMany();
    const own = await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-09T06:00:00Z'));
    expect((await planned()).map((j) => j.occurrence)).toEqual([`visit:${own}:2027-03-10`]);
  });
});

describe('changes after planning', () => {
  it('are re-read when the job runs and planned again', async () => {
    const w = await family();
    const id = await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    await t.prisma.visit.update({ where: { id }, data: { visitOn: day('2027-03-20') } });
    await sendDue(at('2027-03-09T07:00:05Z'));
    expect(push.sent).toHaveLength(0);
    await reminders.plan({}, at('2027-03-19T06:00:00Z'));
    await sendDue(at('2027-03-19T07:00:05Z'));
    expect(push.sent).toHaveLength(1);
  });

  it('follow a new zone, also back to the first one', async () => {
    const w = await family();
    await visit(w, '2027-03-10');
    const zone = (timezone: string) =>
      t.prisma.user.update({ where: { id: w.owner.userId }, data: { timezone } });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    await zone('America/New_York');
    // The job of the old zone runs, finds it is too early and ends.
    await runner.run((await runner.claim(at('2027-03-09T07:00:05Z')))[0]!);
    await t.prisma.job.updateMany({ data: { status: 'DONE' } });
    await zone('Europe/Kyiv');
    await reminders.plan({}, at('2027-03-08T13:00:00Z'));
    expect((await planned()).map((j) => j.runAt)).toEqual(['2027-03-09T07:00:00.000Z']);
  });

  it('respect preferences, removal of the event and ended membership', async () => {
    const w = await family();
    const second = await member(w.familyId, 'PARENT', 'Europe/Kyiv');
    const id = await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    await t.prisma.reminderPreference.create({
      data: { membershipId: w.owner.membershipId!, kind: 'VISIT', enabled: false },
    });
    await t.prisma.membership.update({
      where: { id: second.membershipId },
      data: { status: 'REMOVED' },
    });
    await sendDue(at('2027-03-09T07:00:05Z'));
    expect(push.sent).toHaveLength(0);
    await t.prisma.reminderPreference.deleteMany();
    await t.prisma.visit.delete({ where: { id } });
    await sendDue(at('2027-03-09T07:00:05Z'));
    expect(push.sent).toHaveLength(0);
  });

  it('are planned again right after an API change', async () => {
    const w = await family();
    await request(t.server)
      .put(`/v1/families/${w.familyId}/reminders/preferences`)
      .set(bearer(w.owner.token))
      .send({ preferences: [{ kind: 'VISIT', enabled: true, leadDays: 3 }] })
      .expect(200);
    await request(t.server)
      .patch('/v1/me')
      .set(bearer(w.owner.token))
      .send({ timezone: 'Europe/Warsaw' })
      .expect(200);
    const jobs = await t.prisma.job.findMany({ where: { kind: 'reminders.plan' } });
    expect(jobs.map((j) => j.payload)).toEqual(
      expect.arrayContaining([{ familyId: w.familyId }, { userId: w.owner.userId }]),
    );
  });
});

describe('one notification', () => {
  const NOW = at('2027-03-09T07:00:05Z');
  async function ready() {
    const w = await family();
    await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    return w;
  }

  it('is sent once when a run dies before claiming', async () => {
    await ready();
    const [first] = await runner.claim(NOW);
    expect(first).toBeDefined();
    const [again] = await runner.claim(new Date(NOW.getTime() + LEASE_MS + 1));
    expect(again!.id).toBe(first!.id);
    const [job] = await planned();
    await reminders.send(job!, NOW);
    await reminders.send(job!, NOW);
    expect(push.sent).toHaveLength(1);
  });

  it('is not repeated when a run dies after claiming or after sending', async () => {
    await ready();
    const [job] = await planned();
    const send = vi.spyOn(push, 'send').mockImplementationOnce(() => new Promise(() => undefined));
    void reminders.send(job!, NOW);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    // The row stays SENDING: whether the message left is not known.
    await reminders.send(job!, NOW);
    expect(send).toHaveBeenCalledTimes(1);
    await t.prisma.reminderDelivery.updateMany({
      data: { createdAt: at('2027-03-09T05:00:00Z') },
    });
    await reminders.plan({}, NOW);
    expect((await deliveries()).map((d) => d.status)).toEqual(['UNKNOWN']);
    await reminders.send(job!, NOW);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('never retries an unanswered send', async () => {
    await ready();
    vi.spyOn(push, 'send').mockResolvedValueOnce([{ status: 'unknown' }]);
    await sendDue(NOW);
    await sendDue(NOW);
    expect(push.sent).toHaveLength(0);
    expect((await deliveries()).map((d) => [d.status, d.attempts])).toEqual([['UNKNOWN', 1]]);
  });

  it('retries an explicit refusal', async () => {
    await ready();
    const refused: PushTicket = { status: 'failed', deviceNotRegistered: false };
    vi.spyOn(push, 'send').mockResolvedValueOnce([refused]);
    const [job] = await planned();
    await expect(reminders.send(job!, NOW)).rejects.toThrow();
    expect((await deliveries())[0]!.status).toBe('FAILED');
    await reminders.send(job!, new Date(NOW.getTime() + 30_000));
    expect(push.sent).toHaveLength(1);
    expect((await deliveries()).map((d) => [d.status, d.attempts])).toEqual([['SENT', 2]]);
  });

  it('is planned again after an outage that used up the retries', async () => {
    await ready();
    await t.prisma.job.updateMany({ where: { kind: 'reminders.send' }, data: { status: 'DEAD' } });
    await reminders.plan({}, NOW);
    await sendDue(NOW);
    expect(push.sent).toHaveLength(1);
  });

  it('is not held up by a broken record of another family', async () => {
    const broken = await family();
    await visit(broken, '2027-03-10');
    // The API refuses such a zone; a stored one must not cost the others anything.
    await t.prisma.user.update({ where: { id: broken.owner.userId }, data: { timezone: 'PST' } });
    await ready();
    expect((await planned()).map((j) => j.userId)).not.toContain(broken.owner.userId);
    await sendDue(NOW);
    expect(push.sent).toHaveLength(1);
  });

  it('is not repeated when the lead changes', async () => {
    const w = await ready();
    await sendDue(NOW);
    await t.prisma.reminderPreference.create({
      data: { membershipId: w.owner.membershipId!, kind: 'VISIT', leadDays: 0 },
    });
    await reminders.plan({}, at('2027-03-10T06:00:00Z'));
    await sendDue(at('2027-03-10T07:00:05Z'));
    expect(push.sent).toHaveLength(1);
    expect(await deliveries()).toHaveLength(1);
  });

  it('is not repeated when the next visit is then entered as a visit', async () => {
    const w = await family();
    await visit(w, '2027-01-10', { nextVisitOn: '2027-03-10' });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    await sendDue(NOW);
    await visit(w, '2027-03-10');
    await reminders.plan({}, at('2027-03-09T08:00:00Z'));
    await sendDue(at('2027-03-09T08:00:05Z'));
    expect(push.sent).toHaveLength(1);
  });

  it('forgets a token the service no longer knows', async () => {
    const w = await ready();
    const { expoPushToken } = await t.prisma.device.findFirstOrThrow({
      where: { userId: w.owner.userId },
    });
    push.unregistered.add(expoPushToken!);
    await sendDue(NOW);
    expect((await deliveries())[0]!.status).toBe('SKIPPED');
    expect(
      await t.prisma.device.count({
        where: { userId: w.owner.userId, expoPushToken: { not: null } },
      }),
    ).toBe(0);
  });
});

describe('who and what', () => {
  it('reaches only roles that may see the event, with texts that say nothing', async () => {
    const w = await family();
    await t.prisma.familyEntitlement.create({
      data: { familyId: w.familyId, planKey: 'family', accessUntil: at('2040-01-01T00:00:00Z') },
    });
    await member(w.familyId, 'RELATIVE', 'Europe/Kyiv');
    await member(w.familyId, 'NANNY', 'Europe/Kyiv');
    const polish = await member(w.familyId, 'PARENT', 'Europe/Kyiv', { locale: 'pl' });
    const english = await member(w.familyId, 'PARENT', 'Europe/Kyiv', { locale: 'en' });
    await grantHealth(t, w.familyId, w.owner.userId);
    await visit(w, '2027-03-10');
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { calendarCountry: 'UA', birthDate: day('2027-01-09') },
    });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    const recipients = new Set((await planned()).map((j) => j.userId));
    expect(recipients).toEqual(new Set([w.owner.userId, polish.userId, english.userId]));
    await sendDue(at('2027-03-09T07:00:05Z'));
    expect(push.sent.length).toBeGreaterThanOrEqual(3);
    for (const message of push.sent) {
      expect(message.data).toEqual({ type: 'reminder', familyId: w.familyId });
    }
    const texts = new Set(push.sent.map((m) => `${m.title}\n${m.body}`));
    expect(texts).toEqual(
      new Set(
        LOCALES.map(
          (l) => `${resources[l].reminders.push.title}\n${resources[l].reminders.push.body}`,
        ),
      ),
    );
    const everything = JSON.stringify(
      push.sent.map(({ title, body, data }) => [title, body, data]),
    );
    expect(everything).not.toMatch(
      /Test child|vaccin|doctor|health|dose|щепл|приві|лікар|огляд|вакцин|візит|szczep|lekarz|bilans|wizyt|dawk|visit|check-up/i,
    );
  });

  it.each(['ARCHIVED', 'DELETION_PENDING'] as const)('skips a child that is %s', async (status) => {
    const w = await family();
    await visit(w, '2027-03-10');
    await t.prisma.child.update({ where: { id: w.childId }, data: { status } });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect(await planned()).toEqual([]);
  });

  it('skips a child the free plan leaves read-only', async () => {
    const w = await family();
    const second = randomUUID();
    await t.prisma.child.create({
      data: {
        id: second,
        familyId: w.familyId,
        firstNameEnc: new Uint8Array([1]),
        birthDate: day('2020-01-01'),
        createdAt: later(60_000),
      },
    });
    await visit({ ...w, childId: second }, '2027-03-10');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect(await planned()).toEqual([]);
  });
});

describe('calendar reminders', () => {
  /** Born 2027-01-09: two months on 9 March, when several items begin. */
  async function baby(birth = '2027-01-09') {
    const w = await family();
    await grantHealth(t, w.familyId, w.owner.userId);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { calendarCountry: 'UA', birthDate: day(birth) },
    });
    return w;
  }
  const START = at('2027-03-09T07:00:05Z');

  it('send one message per child and window date, vaccines and check-ups together', async () => {
    const w = await baby();
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect((await planned()).map((j) => j.occurrence)).toEqual([
      expect.stringContaining(`calendar:${w.childId}:2027-03-09:START:`),
    ]);
    await sendDue(START);
    expect((await deliveries()).map((d) => d.kind)).toEqual(['VACCINATION']);
    const doses = await t.prisma.reminderDeliveryDose.findMany({
      where: { childId: w.childId, doseKey: { startsWith: 'UA-' } },
    });
    expect(doses.map((d) => d.doseKey).sort()).toEqual(
      ['UA-CHK-2M', 'UA-DTP-1', 'UA-HEPB-1', 'UA-HIB-1', 'UA-IPV-1'].sort(),
    );
    // Exact ages have no second reminder, and nothing is announced again the next day.
    push.sent.length = 0;
    await reminders.plan({}, at('2027-03-10T06:00:00Z'));
    await sendDue(at('2027-03-12T07:00:05Z'));
    expect(push.sent).toEqual([]);
  });

  it('are sent for the right dates after the birth date is corrected', async () => {
    const w = await baby('2026-12-01');
    await reminders.plan({}, at('2027-02-01T06:00:00Z'));
    await sendDue(at('2027-02-01T07:00:05Z'));
    expect(push.sent).toHaveLength(1);
    push.sent.length = 0;
    const correct = (birthDate: string) =>
      request(t.server)
        .patch(`/v1/families/${w.familyId}/children/${w.childId}`)
        .set(bearer(w.owner.token))
        .send({ birthDate });
    await correct('2026-12-05').expect(200);
    await reminders.plan({}, at('2027-02-05T06:00:00Z'));
    await sendDue(at('2027-02-05T07:00:05Z'));
    expect(push.sent).toHaveLength(1);
    // Saving the same date again announces nothing.
    push.sent.length = 0;
    await correct('2026-12-05').expect(200);
    await reminders.plan({}, at('2027-02-05T08:00:00Z'));
    await sendDue(at('2027-02-06T07:00:05Z'));
    expect(push.sent).toHaveLength(0);
  });

  it('come for a kind that is switched on after the other one of that day went out', async () => {
    const w = await baby();
    const membershipId = w.owner.membershipId!;
    await t.prisma.reminderPreference.create({
      data: { membershipId, kind: 'VACCINATION', leadDays: 0, enabled: false },
    });
    await reminders.plan({}, at('2027-03-09T06:00:00Z'));
    await sendDue(START);
    await t.prisma.reminderPreference.updateMany({ data: { enabled: true } });
    await reminders.plan({}, at('2027-03-10T06:00:00Z'));
    await sendDue(at('2027-03-10T07:00:05Z'));
    expect((await deliveries()).map((d) => d.kind)).toEqual(['CHECKUP', 'VACCINATION']);
    expect(push.sent).toHaveLength(2);
    await reminders.plan({}, at('2027-03-11T06:00:00Z'));
    await sendDue(at('2027-03-11T07:00:05Z'));
    expect(push.sent).toHaveLength(2);
  });

  it('never cover a dose twice when groups overlap', async () => {
    const w = await baby();
    await reminders.plan({}, at('2027-03-09T06:00:00Z'));
    const [whole] = await planned();
    // A dose is marked, which plans a smaller group, and unmarked while that one is sending.
    const { id } = await t.prisma.vaccineRecord.create({
      data: {
        id: randomUUID(),
        familyId: w.familyId,
        childId: w.childId,
        kind: 'VACCINATION',
        doseKey: 'UA-HEPB-1',
        consentUserId: w.owner.userId,
      },
    });
    await reminders.plan({}, at('2027-03-09T06:30:00Z'));
    const part = (await planned()).find((j) => j.occurrence !== whole!.occurrence)!;
    await reminders.send(part, START);
    await t.prisma.vaccineRecord.delete({ where: { id } });
    await reminders.send(whole!, START);
    expect(push.sent).toHaveLength(1);
    // The one left over is announced alone at the next reminder time.
    await reminders.plan({}, at('2027-03-10T06:00:00Z'));
    await sendDue(at('2027-03-10T07:00:05Z'));
    expect(push.sent).toHaveLength(2);
    const doses = await t.prisma.reminderDeliveryDose.findMany({ where: { childId: w.childId } });
    expect(doses).toHaveLength(5);
  });

  it('do not deadlock with edits of the child', async () => {
    const w = await baby();
    const edit = (i: number) =>
      request(t.server)
        .patch(`/v1/families/${w.familyId}/children/${w.childId}`)
        .set(bearer(w.owner.token))
        .send({ firstName: `Name ${i}` });
    for (let round = 0; round < 25; round++) {
      await t.prisma.reminderDelivery.deleteMany();
      await t.prisma.job.deleteMany();
      await reminders.plan({}, at('2027-03-09T06:00:00Z'));
      const [job] = await planned();
      const [, ...edits] = await Promise.all([
        reminders.send(job!, START),
        ...[1, 2, 3, 4].map(edit),
      ]);
      expect(edits.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    }
    expect(push.sent).toHaveLength(25);
  }, 60_000);

  it('are not claimed for a birth date that changed meanwhile', async () => {
    const w = await baby();
    await reminders.plan({}, at('2027-03-09T06:00:00Z'));
    const [job] = await planned();
    const service = t.app.get(RemindersService);
    const load = service.pending.bind(service);
    vi.spyOn(service, 'pending').mockImplementationOnce(async (...args) => {
      const result = await load(...args);
      await t.prisma.child.update({
        where: { id: w.childId },
        data: { birthDate: day('2027-01-20') },
      });
      return result;
    });
    await reminders.send(job!, START);
    expect(push.sent).toEqual([]);
    expect(await t.prisma.reminderDeliveryDose.count({ where: { childId: w.childId } })).toBe(0);
  });

  it('wait for the next reminder time when the child is added inside a window', async () => {
    await baby();
    await reminders.plan({}, at('2027-03-20T12:00:00Z'));
    const moments = new Set((await planned()).map((j) => j.runAt));
    expect(moments).toEqual(new Set(['2027-03-21T07:00:00.000Z']));
  });

  it('remind again a week before a window ends, unless marked', async () => {
    const w = await family();
    await grantHealth(t, w.familyId, w.owner.userId);
    // The Polish 13.–15. month window: 2027-03-09 up to 2027-06-09.
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { calendarCountry: 'PL', birthDate: day('2026-03-09') },
    });
    const END = expect.stringContaining(`calendar:${w.childId}:2027-06-08:END:`);
    await reminders.plan({}, at('2027-06-01T06:00:00Z'));
    expect((await planned()).map((j) => [j.occurrence, j.runAt])).toContainEqual([
      END,
      '2027-06-02T06:00:00.000Z',
    ]);
    for (const doseKey of ['PL-MMR-1', 'PL-PCV-3']) {
      await request(t.server)
        .post(`/v1/families/${w.familyId}/children/${w.childId}/vaccinations/records`)
        .set(bearer(w.owner.token))
        .send({ doseKey })
        .expect(201);
    }
    await sendDue(at('2027-06-02T06:00:05Z'));
    expect((await deliveries()).map((d) => d.occurrence)).not.toContain(END);
  });

  it('are not sent for a dose of one sex while the sex is not given', async () => {
    // Twelve on 9 March 2027: the HPV window opens with the yearly check-up.
    const w = await baby('2015-03-09');
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect((await planned()).map((j) => j.occurrence)).toEqual([
      expect.stringContaining(`calendar:${w.childId}:2027-03-09:START:`),
    ]);
    const { body } = await request(t.server)
      .get(`/v1/families/${w.familyId}/children/${w.childId}/vaccinations`)
      .set(bearer(w.owner.token))
      .expect(200);
    expect(body.items).toContainEqual(
      expect.objectContaining({ doseKey: 'UA-HPV-1', sexUnspecified: true }),
    );
    await sendDue(START);
    const told = () =>
      t.prisma.reminderDeliveryDose.count({ where: { doseKey: 'UA-HPV-1', stage: 'START' } });
    expect(await told()).toBe(0);
    // The check-up of that day went out already; the vaccine still gets its own.
    await t.prisma.child.update({ where: { id: w.childId }, data: { sex: 'FEMALE' } });
    await reminders.plan({}, at('2027-03-10T06:00:00Z'));
    await sendDue(at('2027-03-10T07:00:05Z'));
    expect(await told()).toBe(1);
    expect(push.sent).toHaveLength(2);
  });

  it('stop without consent and go away with the child', async () => {
    const w = await baby();
    await t.prisma.consent.updateMany({ data: { withdrawnAt: new Date() } });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    expect(await planned()).toEqual([]);
    await t.prisma.consent.updateMany({ data: { withdrawnAt: null } });
    await reminders.plan({}, at('2027-03-08T12:00:00Z'));
    await sendDue(START);
    expect(await deliveries()).not.toEqual([]);
    await t.prisma.$transaction((tx) =>
      t.app.get(ChildPurger).run(tx, { familyId: w.familyId, childId: w.childId }),
    );
    expect(await deliveries()).toEqual([]);
  });

  it('are listed for local notifications, without what was sent', async () => {
    const w = await family();
    await grantHealth(t, w.familyId, w.owner.userId);
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const id = await visit(w, soon);
    const { body } = await request(t.server)
      .get(`/v1/families/${w.familyId}/reminders/upcoming`)
      .set(bearer(w.owner.token))
      .expect(200);
    expect(body.reminders).toEqual([
      {
        id: `visit:${id}:${soon}`,
        kind: 'VISIT',
        childId: w.childId,
        at: expect.any(String),
        date: soon,
      },
    ]);
  });
});

describe('preferences', () => {
  it('show only the kinds the role may see', async () => {
    const w = await family();
    const relative = await member(w.familyId, 'RELATIVE', 'Europe/Kyiv');
    const read = async (who: Person) =>
      (
        await request(t.server)
          .get(`/v1/families/${w.familyId}/reminders/preferences`)
          .set(bearer(who.token))
          .expect(200)
      ).body.preferences;
    expect(await read(relative)).toEqual([]);
    expect(await read(w.owner)).toEqual([
      { kind: 'VISIT', enabled: true, leadDays: 1 },
      { kind: 'VACCINATION', enabled: true, leadDays: 1 },
      { kind: 'CHECKUP', enabled: true, leadDays: 1 },
    ]);
  });
});
