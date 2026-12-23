import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/core/auth/tokens.js';
import { bearer, fakeMail, resetLimits } from '../helpers/auth.js';
import { createKeyedFamily, createPerson } from '../helpers/family.js';
import {
  client,
  DAY,
  familyWorld,
  runJobs,
  startApp,
  type FamilyWorld,
  type Person,
  type TestApp,
} from '../members/world.js';
import { openBlocker } from '../health/block.js';
import { createInvite } from './seed.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));

interface Created {
  invite: { id: string; expiresAt: string };
  token: string;
  code: string;
  url: string;
}

const create = async (w: FamilyWorld, body: object) =>
  (await client(t, w.owner).post(`${w.base}/invites`, body).expect(201)).body as Created;
const accept = (who: Person, secret: object) =>
  client(t, who).post('/v1/invites/accept', { displayName: 'Guest', ...secret });
const preview = (who: Person, secret: object) => client(t, who).post('/v1/invites/preview', secret);
const days = (iso: string) => (Date.parse(iso) - Date.now()) / DAY;

/** A family with the owner alone, so that a second parent can be invited. */
async function single() {
  const { familyId, childId } = await createKeyedFamily(t);
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const base = `/v1/families/${familyId}`;
  return { familyId, childId, owner, base } as unknown as FamilyWorld;
}

describe('creating', () => {
  it('stores only hashes and gives the secrets once', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE', label: 'Granny' });
    expect(made.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(made.url).toBe(`https://web.test/i/${made.token}`);
    const row = await t.prisma.invite.findUniqueOrThrow({ where: { id: made.invite.id } });
    expect(Buffer.from(row.tokenHash)).toEqual(Buffer.from(hashToken(made.token)));
    const stored = JSON.stringify(row) + Buffer.from(row.labelEnc!).toString();
    for (const secret of [made.code, made.token, 'Granny']) expect(stored).not.toContain(secret);
    const { body } = await client(t, w.second).get(`${w.base}/invites`).expect(200);
    expect(body).toMatchObject({ invites: [{ role: 'RELATIVE', label: 'Granny' }] });
    expect(JSON.stringify(body)).not.toContain(made.code);
  });

  it('gives a parent 48 hours and others 7 days, never beyond the access', async () => {
    const w = await single();
    expect(days((await create(w, { role: 'PARENT' })).invite.expiresAt)).toBeCloseTo(2, 2);
    await t.prisma.familyEntitlement.create({
      data: { familyId: w.familyId, planKey: 'family', accessUntil: new Date(Date.now() + DAY) },
    });
    expect(days((await create(w, { role: 'RELATIVE' })).invite.expiresAt)).toBeCloseTo(7, 2);
    const until = new Date(Date.now() + DAY).toISOString();
    const nanny = await create(w, { role: 'NANNY', accessExpiresAt: until });
    expect(nanny.invite.expiresAt).toBe(until);
  });

  it('checks the term, the plan and the number of parents', async () => {
    const w = await familyWorld(t);
    const post = (body: object) => client(t, w.owner).post(`${w.base}/invites`, body);
    await post({ role: 'NANNY' }).expect(400);
    await post({ role: 'PARENT', accessExpiresAt: new Date(Date.now() + DAY) }).expect(400);
    await post({ role: 'NANNY', accessExpiresAt: new Date(Date.now() - DAY) }).expect(400);
    await post({ role: 'RELATIVE' }).expect(402);
    const full = await post({ role: 'PARENT' }).expect(409);
    expect(full.body).toMatchObject({ error: { code: 'PARENT_LIMIT' } });
    expect(await t.prisma.invite.count({ where: { familyId: w.familyId } })).toBe(0);
  });

  it('is limited to 20 a day per family', async () => {
    const w = await single();
    for (let i = 0; i < 20; i += 1) await create(w, { role: 'PARENT' });
    await client(t, w.owner).post(`${w.base}/invites`, { role: 'PARENT' }).expect(429);
  });
});

describe('preview and accept', () => {
  it('shows the family, the role and the sections, and nothing about children', async () => {
    const w = await familyWorld(t, { paid: true });
    await client(t, w.owner).patch(w.base, { name: 'Our family' }).expect(200);
    const made = await create(w, { role: 'RELATIVE' });
    const guest = await createPerson(t);
    const { body } = await preview(guest, { token: made.token }).expect(200);
    expect(Object.keys(body as object).sort()).toEqual(
      ['accessExpiresAt', 'expiresAt', 'familyName', 'role', 'sections'].sort(),
    );
    expect(body).toMatchObject({ familyName: 'Our family', role: 'RELATIVE' });
    expect((body as { sections: object[] }).sections).toContainEqual({
      id: 'medications',
      access: 'none',
    });
    expect(JSON.stringify(body)).not.toContain('Test child');
  });

  it('joins by a typed code, once, and tells every parent', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE', label: 'Granny' });
    const guest = await createPerson(t);
    const typed = `${made.code.slice(0, 4)}-${made.code.slice(4)}`.toLowerCase();
    const { body } = await accept(guest, { code: typed }).expect(200);
    expect(body).toEqual({ familyId: w.familyId, role: 'RELATIVE', accessExpiresAt: null });
    await client(t, guest).get(w.base).expect(200);
    await accept(guest, { code: made.code }).expect(404);
    await accept(await createPerson(t), { token: made.token }).expect(404);
    for (const parent of [w.owner, w.second]) {
      expect(
        await t.prisma.notice.count({ where: { userId: parent.userId, kind: 'member.joined' } }),
      ).toBe(1);
    }
    await runJobs(t);
    const letters = fakeMail(t).messages.filter((m) => m.to === w.second.email);
    expect(letters).toHaveLength(1);
    expect(letters[0]!.text + letters[0]!.subject).not.toMatch(/Granny|Test child/);
    const members = await client(t, w.owner).get(`${w.base}/members`).expect(200);
    expect(JSON.stringify(members.body)).toContain('Guest');
    expect(JSON.stringify(members.body)).not.toContain('Granny');
  });

  it('asks a newcomer for their name instead of showing the label', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE', label: 'Granny' });
    const guest = await createPerson(t);
    const nameless = await client(t, guest)
      .post('/v1/invites/accept', { token: made.token })
      .expect(400);
    expect(nameless.body).toMatchObject({
      error: { code: 'VALIDATION', fields: [{ path: 'displayName', code: 'required' }] },
    });
    await accept(guest, { token: made.token }).expect(200);
  });

  it('refuses members, the inviter included, and leaves the invitation usable', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE' });
    for (const member of [w.owner, w.second, w.relative, w.nanny]) {
      await accept(member, { token: made.token }).expect(409);
    }
    await accept(await createPerson(t), { token: made.token }).expect(200);
  });

  it('answers one way to unknown, used, revoked, expired and orphaned invitations', async () => {
    const w = await familyWorld(t, { paid: true });
    const guest = await createPerson(t);
    const invite = (createdById: string, expiresAt?: Date) =>
      createInvite(t, { familyId: w.familyId, createdById, role: 'RELATIVE', expiresAt });
    const revoked = await invite(w.owner.membershipId!);
    await client(t, w.owner).del(`${w.base}/invites/${revoked.id}`).expect(204);
    await client(t, w.owner).del(`${w.base}/invites/${revoked.id}`).expect(204);
    const expired = await invite(w.owner.membershipId!, new Date(Date.now() - 1000));
    const orphaned = await invite(w.second.membershipId!);
    await t.prisma.membership.update({
      where: { id: w.second.membershipId },
      data: { role: 'RELATIVE' },
    });
    const answers = [];
    for (const secret of [
      { token: 'A'.repeat(22) },
      { code: '00000000' },
      { token: revoked.token },
      { code: revoked.code },
      { token: expired.token },
      { token: orphaned.token },
    ]) {
      await resetLimits(t);
      for (const call of [preview, accept]) {
        const { status, body } = await call(guest, secret);
        const { error } = body as { error: { code: string; fields?: unknown } };
        answers.push([status, error.code, error.fields]);
      }
    }
    expect(new Set(answers.map((a) => JSON.stringify(a)))).toEqual(
      new Set([JSON.stringify([404, 'NOT_FOUND', undefined])]),
    );
  });

  it('cannot be revoked once used', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE' });
    await accept(await createPerson(t), { token: made.token }).expect(200);
    await client(t, w.owner).del(`${w.base}/invites/${made.invite.id}`).expect(409);
  });

  it('checks the plan again', async () => {
    const w = await familyWorld(t, { paid: true });
    const made = await create(w, { role: 'RELATIVE' });
    await t.prisma.familyEntitlement.delete({ where: { familyId: w.familyId } });
    await accept(await createPerson(t), { token: made.token }).expect(402);
  });

  it('rejects malformed secrets before looking anything up', async () => {
    const guest = await createPerson(t);
    for (const body of [
      {},
      { token: "' OR 1=1 --" },
      { token: 'A'.repeat(10_000) },
      { code: 'UUUUUUUU' },
      { code: 'A'.repeat(1000) },
      { token: 'A'.repeat(22), code: '00000000' },
      { token: ['A'.repeat(22)] },
    ]) {
      await accept(guest, body).expect(400);
    }
    await request(t.server).post('/v1/invites/preview').send({ code: '00000000' }).expect(401);
  });

  it('limits guessing per user and per address', async () => {
    const guess = async (who: Person) => (await preview(who, { code: '00000000' })).status;
    const one = await createPerson(t);
    for (let i = 0; i < 10; i += 1) expect(await guess(one)).toBe(404);
    expect(await guess(one)).toBe(429);
    for (let user = 0; user < 2; user += 1) {
      const next = await createPerson(t);
      // The refused attempt above counted for the address too.
      for (let i = 0; i < 9; i += 1) await guess(next);
    }
    const fresh = await createPerson(t);
    const statuses = [await guess(fresh), await guess(fresh)];
    expect(statuses.at(-1)).toBe(429);
    const limited = await request(t.server)
      .post('/v1/invites/accept')
      .set(bearer(fresh.token))
      .send({ code: '00000000' })
      .expect(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('races', () => {
  /** Holds the family row until both requests wait, then lets them run. */
  async function together(familyId: string, calls: (() => PromiseLike<{ status: number }>)[]) {
    const blocker = await openBlocker(t);
    try {
      await blocker.query('SELECT id FROM families WHERE id = $1 FOR UPDATE', [familyId]);
      const running = [];
      for (const call of calls) {
        running.push(Promise.resolve(call()));
        await blocker.waitForWaiter(running.at(-1)!);
      }
      await blocker.commit();
      return (await Promise.all(running)).map((response) => response.status);
    } finally {
      await blocker.close();
    }
  }

  it('lets only one of two invited parents in', async () => {
    const w = await single();
    const [a, b] = [await create(w, { role: 'PARENT' }), await create(w, { role: 'PARENT' })];
    const [one, two] = [await createPerson(t), await createPerson(t)];
    const statuses = await together(w.familyId, [
      () => accept(one, { token: a.token }),
      () => accept(two, { token: b.token }),
    ]);
    expect(statuses.sort()).toEqual([200, 409]);
    expect(
      await t.prisma.membership.count({ where: { familyId: w.familyId, role: 'PARENT' } }),
    ).toBe(2);
  });

  it('uses one invitation once', async () => {
    const w = await single();
    const made = await create(w, { role: 'PARENT' });
    const [one, two] = [await createPerson(t), await createPerson(t)];
    const statuses = await together(w.familyId, [
      () => accept(one, { token: made.token }),
      () => accept(two, { code: made.code }),
    ]);
    expect(statuses.sort()).toEqual([200, 404]);
  });

  it('gives nothing to an invitation whose inviter is being removed', async () => {
    const w = await familyWorld(t, { paid: true });
    const invite = await createInvite(t, {
      familyId: w.familyId,
      createdById: w.second.membershipId!,
      role: 'RELATIVE',
    });
    const guest = await createPerson(t);
    const statuses = await together(w.familyId, [
      () => client(t, w.owner).del(`${w.base}/members/${w.second.membershipId}`),
      () => accept(guest, { token: invite.token }),
    ]);
    expect(statuses).toEqual([200, 404]);
    await client(t, guest).get(w.base).expect(404);
  });
});

describe('the store review account', () => {
  it('neither creates nor accepts invitations', async () => {
    const email = 'review@test.example';
    const app = await startApp({
      variables: {
        REVIEW_LOGIN_EMAIL: email,
        REVIEW_LOGIN_CODE: '123456789012',
        REVIEW_LOGIN_UNTIL: new Date(Date.now() + DAY).toISOString(),
      },
    });
    try {
      const { familyId } = await createKeyedFamily(app);
      const review = await createPerson(app, { familyId, role: 'PARENT', isOwner: true });
      await app.prisma.user.update({ where: { id: review.userId }, data: { email } });
      await client(app, review)
        .post(`/v1/families/${familyId}/invites`, { role: 'PARENT' })
        .expect(403);
      await client(app, review).post('/v1/invites/accept', { code: '00000000' }).expect(403);
    } finally {
      await app.close();
    }
  });
});
