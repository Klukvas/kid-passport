import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MembershipEnded } from '../../src/core/registries/registries.js';
import { seedAllergy, seedContact, seedMedication } from '../health/seed.js';
import { client, familyWorld, startApp, type TestApp } from '../health/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

async function filled() {
  const w = await familyWorld(t);
  await seedAllergy(t, w, w.owner.userId, 'Peanut');
  await seedMedication(t, w, w.owner.userId, 'Cetirizine');
  await seedContact(t, w.familyId, { name: 'Everyone' });
  await seedContact(t, w.familyId, { childId: w.childId, name: 'This child' });
  await client(t, w.owner).put(`${w.child}/blood-group`, { bloodGroup: 'A+' }).expect(200);
  return w;
}

describe('card in the app', () => {
  it('is full for parents and the nanny, reduced for a relative', async () => {
    const w = await filled();
    for (const who of [w.owner, w.second, w.nanny]) {
      const { body } = await client(t, who).get(`${w.child}/emergency-card`).expect(200);
      expect(body).toMatchObject({
        view: 'full',
        bloodGroup: 'A+',
        medications: [{ name: 'Cetirizine', dosage: null }],
        allergies: [{ allergen: 'Peanut', reaction: null, action: null }],
        contacts: [{ name: 'Everyone' }, { name: 'This child' }],
      });
    }
    const { body } = await client(t, w.relative).get(`${w.child}/emergency-card`).expect(200);
    expect(body.view).toBe('reduced');
    expect(body).not.toHaveProperty('medications');
    expect(body).not.toHaveProperty('bloodGroup');
    const views = await t.prisma.auditLog.findMany({
      where: { familyId: w.familyId, target: 'emergencyCard' },
    });
    expect(views).toHaveLength(4);
  });

  it('does not decrypt medications or the blood group for a relative', async () => {
    const w = await filled();
    const garbage = new Uint8Array([9, 9, 9]);
    await t.prisma.medication.updateMany({
      where: { familyId: w.familyId },
      data: { nameEnc: garbage },
    });
    await t.prisma.child.update({ where: { id: w.childId }, data: { bloodGroupEnc: garbage } });
    await client(t, w.relative).get(`${w.child}/emergency-card`).expect(200);
    await client(t, w.nanny).get(`${w.child}/emergency-card`).expect(500);
  });
});

describe('the time of the last change', () => {
  it('does not move for edits of what the role cannot see', async () => {
    const w = await filled();
    const updatedAt = async (who: typeof w.owner) =>
      (await client(t, who).get(`${w.child}/emergency-card`).expect(200)).body.updatedAt as string;
    const relative = await updatedAt(w.relative);
    const nanny = await updatedAt(w.nanny);
    const owner = client(t, w.owner);
    await owner.put(`${w.child}/notes`, { notes: 'hidden' }).expect(200);
    await owner.patch(w.child, { lastName: 'Hidden' }).expect(200);
    expect(await updatedAt(w.relative)).toBe(relative);
    expect(await updatedAt(w.nanny)).toBe(nanny);
    await owner.put(`${w.child}/blood-group`, { bloodGroup: 'B+' }).expect(200);
    await owner.post(`${w.child}/medications`, { name: 'New' }).expect(201);
    expect(await updatedAt(w.relative)).toBe(relative);
    expect((await updatedAt(w.nanny)) > nanny).toBe(true);
    await owner.post(`${w.child}/allergies`, { allergen: 'New' }).expect(201);
    expect((await updatedAt(w.relative)) > relative).toBe(true);
  });
});

describe('contacts', () => {
  it('creates, edits, moves and deletes', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.base}/emergency-contacts`;
    const { body } = await owner
      .post(url, { name: 'Тато', relationKey: 'father', phone: '+380 00 000 00 01' })
      .expect(201);
    expect(body).toMatchObject({ childId: null, position: 0 });
    const { body: moved } = await owner
      .patch(`${url}/${body.id}`, { childId: w.childId, name: 'Батько' })
      .expect(200);
    expect(moved).toMatchObject({ childId: w.childId, name: 'Батько', phone: body.phone });
    expect((await client(t, w.nanny).get(url).expect(200)).body.contacts).toEqual([moved]);
    await owner.del(`${url}/${body.id}`).expect(204);
  });

  it('checks the child named in the body', async () => {
    const w = await familyWorld(t);
    const other = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.base}/emergency-contacts`;
    const contact = { name: 'X', relationKey: 'other', phone: '+380000000000' };
    await owner.post(url, { ...contact, childId: other.childId }).expect(400);
    const id = await seedContact(t, w.familyId, { childId: w.childId });

    const status = (value: 'ARCHIVED' | 'DELETION_PENDING') =>
      t.prisma.child.update({ where: { id: w.childId }, data: { status: value } });
    await status('ARCHIVED');
    const refused = await owner.post(url, { ...contact, childId: w.childId }).expect(402);
    expect(refused.body.error.code).toBe('CHILD_READ_ONLY');
    await owner.patch(`${url}/${id}`, { childId: null }).expect(402);

    await status('DELETION_PENDING');
    await owner.post(url, { ...contact, childId: w.childId }).expect(400);
    expect((await owner.get(url).expect(200)).body.contacts).toEqual([]);
    await owner.patch(`${url}/${id}`, {}).expect(404);
    await owner.del(`${url}/${id}`).expect(404);
  });
});

describe('end of a membership', () => {
  it.each([
    ['PARENT', true],
    ['NANNY', false],
  ] as const)('of a %s revokes the links: %s', async (role, revoked) => {
    const w = await familyWorld(t);
    await client(t, w.owner).post(`${w.child}/emergency-links`).expect(201);
    await t.prisma.$transaction((tx) =>
      t.app.get(MembershipEnded).run(tx, {
        familyId: w.familyId,
        membershipId: w.second.membershipId!,
        userId: w.second.userId,
        role,
      }),
    );
    const link = await t.prisma.emergencyLink.findFirstOrThrow({
      where: { familyId: w.familyId },
    });
    expect(link.revokedAt !== null).toBe(revoked);
  });
});
