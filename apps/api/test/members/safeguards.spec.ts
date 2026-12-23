import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { familyMail, formatMailDate } from '../../src/features/members/mail/family-mail.js';
import { transferRequestMail } from '../../src/features/ownership/mail.js';
import { fakeMail, resetLimits } from '../helpers/auth.js';
import { createPerson } from '../helpers/family.js';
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
beforeEach(() => resetLimits(t));

const member = (w: FamilyWorld, who = w.second) => `${w.base}/members/${who.membershipId}`;
const allergies = ({ familyId }: FamilyWorld) =>
  t.prisma.allergy.findMany({ where: { familyId }, orderBy: { createdAt: 'asc' } });
const lettersTo = async (email: string) => {
  await runJobs(t);
  return fakeMail(t).messages.filter((m) => m.to === email);
};
const withdrawDirectly = (w: FamilyWorld, userId: string) =>
  t.prisma.consent.updateMany({
    where: { familyId: w.familyId, userId, kind: 'HEALTH_DATA' },
    data: { withdrawnAt: new Date() },
  });
const grant = (w: FamilyWorld, who: FamilyWorld['owner']) =>
  client(t, who)
    .post(`${w.base}/consents`, { kind: 'HEALTH_DATA', textVersion: 'draft-1', locale: 'uk' })
    .expect(201);
const queueSnapshot = ({ familyId }: FamilyWorld) =>
  t.prisma.exportRequest.create({
    data: { id: randomUUID(), familyId, requestedBy: randomUUID(), reason: 'PARENT_REMOVED' },
  });

describe('a parent who was demoted first', () => {
  it('keeps the right to export when removed later, and is told the date both times', async () => {
    const w = await familyWorld(t, { paid: true });
    const year = String(new Date(Date.now() + 14 * DAY).getFullYear());
    await client(t, w.owner).patch(member(w), { role: 'RELATIVE' }).expect(200);
    const { exportUntil } = await membership(t, w.second);
    expect((await lettersTo(w.second.email)).at(-1)!.text).toContain(year);

    await client(t, w.owner).del(member(w)).expect(200);
    expect((await membership(t, w.second)).exportUntil).toEqual(exportUntil);
    const notice = await t.prisma.notice.findFirstOrThrow({
      where: { userId: w.second.userId, kind: 'member.removedYou' },
    });
    expect(notice.params).toMatchObject({ exportUntil: exportUntil!.toISOString() });
    expect((await lettersTo(w.second.email)).at(-1)!.text).toContain(year);
  });
});

describe('a withdrawal that waits', () => {
  it('erases only what it covered, not rows the same parent inherits later', async () => {
    const w = await familyWorld(t, { paid: true });
    await t.prisma.allergy.create({ data: allergy(w, w.owner.userId) });
    await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
    await queueSnapshot(w);
    await client(t, w.second)
      .post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true })
      .expect(200);
    await grant(w, w.second);
    await client(t, w.owner)
      .post(`${w.base}/ownership-transfers`, {
        kind: 'DIRECT',
        toMembershipId: w.second.membershipId,
      })
      .expect(201);
    await client(t, w.owner).post(`${w.base}/leave`).expect(204);
    await t.prisma.exportRequest.updateMany({
      where: { familyId: w.familyId },
      data: { status: 'READY' },
    });
    const [inherited] = await allergies(w);
    await runJobs(t, 'consents.erase');
    expect(await allergies(w)).toMatchObject([
      { id: inherited!.id, consentUserId: w.second.userId },
    ]);
  });
});

describe('records that nobody else covers', () => {
  it('are announced to the other parent, whose consent keeps them', async () => {
    const w = await familyWorld(t, { paid: true });
    await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
    await withdrawDirectly(w, w.owner.userId);
    await client(t, w.owner)
      .del(`${member(w)}?confirm=1`)
      .expect(200);
    const notice = await t.prisma.notice.findFirstOrThrow({
      where: { userId: w.owner.userId, kind: 'member.recordsWaiting' },
    });
    const { until } = notice.params as { until: string };
    expect((Date.parse(until) - Date.now()) / DAY).toBeCloseTo(1, 2);
    const letter = (await lettersTo(w.owner.email)).at(-1)!;
    expect(letter.text).toContain(String(new Date(until).getFullYear()));

    await grant(w, w.owner);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + DAY + 60_000);
    await runJobs(t, 'members.erase-records');
    vi.useRealTimers();
    expect(await allergies(w)).toMatchObject([{ consentUserId: w.owner.userId }]);
  });

  it('are not deleted when there are more of them than the person was shown', async () => {
    const w = await familyWorld(t, { paid: true });
    await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
    await withdrawDirectly(w, w.owner.userId);
    await t.prisma.allergy.create({ data: allergy(w, w.second.userId) });
    const grown = await client(t, w.owner)
      .del(`${member(w)}?confirm=1`)
      .expect(409);
    expect(grown.body).toMatchObject({
      error: {
        code: 'CONFLICT',
        fields: [{ path: 'confirm', code: 'invalid' }],
        preview: { moved: {}, deleted: { allergies: 2 } },
      },
    });
    expect((await membership(t, w.second)).status).toBe('ACTIVE');
    await client(t, w.owner)
      .del(`${member(w)}?confirm=2`)
      .expect(200);
  });
});

describe('a date in a Ukrainian letter', () => {
  it('does not double the period after "р."', () => {
    const at = formatMailDate(new Date('2027-01-05T12:00:00Z'), 'uk', 'UTC');
    for (const kind of ['accessEndedExport', 'accessChangedExport', 'snapshotRequested'] as const) {
      const { text } = familyMail('a@example.com', 'uk', kind, at);
      expect(text).toContain('2027 р.');
      expect(text).not.toContain('р..');
    }
    const letter = { date: at, link: 'https://example.com' };
    expect(transferRequestMail('a@example.com', 'uk', letter).text).not.toContain('р..');
  });
});

describe('a removal', () => {
  it('switches off every open invitation and says how many', async () => {
    const w = await familyWorld(t, { paid: true });
    const relative = await joinAs(t, w, { role: 'RELATIVE' }, await createPerson(t));
    const spare = await client(t, w.owner)
      .post(`${w.base}/invites`, { role: 'RELATIVE' })
      .expect(201);
    const { body } = await client(t, w.owner).del(member(w, relative)).expect(200);
    expect(body).toEqual({ invitesRevoked: 1 });
    await client(t, relative)
      .post('/v1/invites/accept', {
        token: (spare.body as { token: string }).token,
        displayName: 'Again',
      })
      .expect(404);
  });
});
