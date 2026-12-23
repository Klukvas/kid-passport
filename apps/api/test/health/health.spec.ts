import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ChildPurger,
  ConsentEraser,
  type ErasureScope,
} from '../../src/core/registries/registries.js';
import { client, familyWorld, plaintextHits, startApp, type TestApp } from './world.js';
import {
  seedAllergy,
  seedCondition,
  seedContact,
  seedDoctor,
  seedMedication,
  seedPhoto,
  seedVisit,
} from './seed.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const rows = async (familyId: string) => ({
  allergies: await t.prisma.allergy.count({ where: { familyId } }),
  medications: await t.prisma.medication.count({ where: { familyId } }),
  conditions: await t.prisma.healthCondition.count({ where: { familyId } }),
  visits: await t.prisma.visit.count({ where: { familyId } }),
});
const none = { allergies: 0, medications: 0, conditions: 0, visits: 0 };

const lists = [
  ['allergies', { allergen: 'Арахіс', reaction: 'Висип' }, { reaction: 'Набряк' }],
  ['medications', { name: 'Цетиризин', dosage: '5 крапель' }, { dosage: '6 крапель' }],
  ['conditions', { text: 'Носить окуляри' }, { text: 'Окуляри для читання' }],
] as const;

describe.each(lists)('%s', (path, input, change) => {
  it('creates, lists, edits and deletes; the creator does not change', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.child}/${path}`;
    const { body: created } = await owner.post(url, input).expect(201);
    expect(created).toMatchObject({ ...input, position: 0 });
    const { body: edited } = await client(t, w.second)
      .patch(`${url}/${created.id}`, change)
      .expect(200);
    expect(edited).toMatchObject({ ...input, ...change });
    const { body } = await owner.get(url).expect(200);
    expect(body[path]).toEqual([edited]);

    const model = {
      allergies: 'allergy',
      medications: 'medication',
      conditions: 'healthCondition',
    };
    const delegate = t.prisma[model[path] as 'allergy'];
    const stored = await delegate.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.consentUserId).toBe(w.owner.userId);

    await owner.del(`${url}/${created.id}`).expect(204);
    await owner.del(`${url}/${created.id}`).expect(404);
  });

  it('refuses a write without the consent of the author and writes nothing', async () => {
    const w = await familyWorld(t);
    const url = `${w.child}/${path}`;
    const { body: created } = await client(t, w.owner).post(url, input).expect(201);
    await t.prisma.consent.updateMany({
      where: { userId: w.second.userId },
      data: { withdrawnAt: new Date() },
    });
    const before = await rows(w.familyId);
    const second = client(t, w.second);
    for (const response of [
      await second.post(url, input),
      await second.patch(`${url}/${created.id}`, change),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('CONSENT_REQUIRED');
    }
    expect(await rows(w.familyId)).toEqual(before);
    const { body } = await client(t, w.owner).get(url).expect(200);
    expect(body[path][0]).toMatchObject(input);
  });

  it('cannot reach a row through another child or family', async () => {
    const w = await familyWorld(t, { paid: true });
    const other = await familyWorld(t);
    const owner = client(t, w.owner);
    const { body: created } = await owner.post(`${w.child}/${path}`, input).expect(201);
    const { body: sibling } = await owner
      .post(`${w.base}/children`, { firstName: 'Sibling', birthDate: '2021-01-01' })
      .expect(201);
    const wrongChild = `${w.base}/children/${sibling.id}/${path}/${created.id}`;
    await owner.patch(wrongChild, change).expect(404);
    await owner.del(wrongChild).expect(404);
    await client(t, other.owner).del(`${other.child}/${path}/${created.id}`).expect(404);
  });
});

describe('plan and child status', () => {
  it('keeps allergies and medications editable for an inactive child, not conditions', async () => {
    const w = await familyWorld(t, { paid: true });
    const owner = client(t, w.owner);
    const { body: second } = await owner
      .post(`${w.base}/children`, { firstName: 'Second', birthDate: '2021-01-01' })
      .expect(201);
    await t.prisma.familyEntitlement.delete({ where: { familyId: w.familyId } });
    const child = `${w.base}/children/${second.id}`;
    await owner.post(`${child}/allergies`, { allergen: 'Dust' }).expect(201);
    await owner.post(`${child}/medications`, { name: 'Medicine' }).expect(201);
    const refused = await owner.post(`${child}/conditions`, { text: 'Note' }).expect(402);
    expect(refused.body.error.code).toBe('CHILD_READ_ONLY');

    await t.prisma.child.update({ where: { id: second.id }, data: { status: 'ARCHIVED' } });
    await owner.post(`${child}/allergies`, { allergen: 'Dust' }).expect(402);
    await owner.get(`${child}/allergies`).expect(200);
  });
});

describe('view log', () => {
  it('folds views whatever the letter case of the ids in the address', async () => {
    const w = await familyWorld(t);
    const relative = client(t, w.relative);
    await relative.get(`${w.child}/allergies`).expect(200);
    const upper = `/v1/families/${w.familyId.toUpperCase()}/children/${w.childId.toUpperCase()}`;
    await relative.get(`${upper}/allergies`).expect(200);
    expect(await t.prisma.auditLog.count({ where: { familyId: w.familyId } })).toBe(1);
  });

  it('logs a view once per 15 minutes, ids and enums only', async () => {
    const w = await familyWorld(t);
    const relative = client(t, w.relative);
    await relative.get(`${w.child}/allergies`).expect(200);
    await relative.get(`${w.child}/allergies`).expect(200);
    const log = await t.prisma.auditLog.findMany({ where: { familyId: w.familyId } });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      action: 'SECTION_VIEWED',
      target: 'allergies',
      childId: w.childId,
      actorUserId: w.relative.userId,
      metadata: null,
    });
  });
});

async function fill(w: Awaited<ReturnType<typeof familyWorld>>, by: typeof w.owner) {
  await seedAllergy(t, w, by.userId);
  await seedMedication(t, w, by.userId);
  await seedCondition(t, w, by.userId);
  await seedVisit(t, w, by.userId);
}

const withdraw = (w: Awaited<ReturnType<typeof familyWorld>>, who: typeof w.owner) =>
  client(t, who).post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true });

describe('withdrawal of HEALTH_DATA', () => {
  it('by the second parent erases only what that parent created or last set', async () => {
    const w = await familyWorld(t);
    await fill(w, w.owner);
    await fill(w, w.second);
    await client(t, w.owner).put(`${w.child}/blood-group`, { bloodGroup: 'A+' }).expect(200);
    await client(t, w.second).put(`${w.child}/notes`, { notes: 'Second' }).expect(200);
    await seedContact(t, w.familyId);
    await client(t, w.owner).post(`${w.child}/emergency-links`).expect(201);

    const { body } = await withdraw(w, w.second).expect(200);
    expect(body.counts).toEqual({
      allergies: 1,
      medications: 1,
      conditions: 1,
      visits: 1,
      vaccinations: 0,
      bloodGroup: 0,
      notes: 1,
    });
    expect(await rows(w.familyId)).toEqual({
      allergies: 1,
      medications: 1,
      conditions: 1,
      visits: 1,
    });
    const child = await t.prisma.child.findUniqueOrThrow({ where: { id: w.childId } });
    expect(child.bloodGroupEnc).not.toBeNull();
    expect([child.notesEnc, child.notesConsentUserId]).toEqual([null, null]);
    expect(await t.prisma.emergencyLink.count({ where: { familyId: w.familyId } })).toBe(1);
    expect(await t.prisma.emergencyContact.count({ where: { familyId: w.familyId } })).toBe(1);
  });

  it('by the owner erases everything of the family and nothing of another one', async () => {
    const w = await familyWorld(t);
    const other = await familyWorld(t);
    await fill(w, w.owner);
    await fill(w, w.second);
    await fill(other, other.owner);
    await client(t, w.second).put(`${w.child}/blood-group`, { bloodGroup: 'B-' }).expect(200);
    await withdraw(w, w.owner).expect(200);
    expect(await rows(w.familyId)).toEqual(none);
    const child = await t.prisma.child.findUniqueOrThrow({ where: { id: w.childId } });
    expect([child.bloodGroupEnc, child.bloodConsentUserId]).toEqual([null, null]);
    expect(await rows(other.familyId)).toEqual({
      allergies: 1,
      medications: 1,
      conditions: 1,
      visits: 1,
    });
  });

  it('lets a value be cleared without consent but not set', async () => {
    const w = await familyWorld(t);
    const second = client(t, w.second);
    await second.put(`${w.child}/blood-group`, { bloodGroup: 'A+' }).expect(200);
    await t.prisma.consent.updateMany({
      where: { userId: w.second.userId },
      data: { withdrawnAt: new Date() },
    });
    await second.put(`${w.child}/blood-group`, { bloodGroup: 'B+' }).expect(409);
    await second.put(`${w.child}/notes`, { notes: 'x' }).expect(409);
    const { body } = await second.put(`${w.child}/blood-group`, { bloodGroup: null }).expect(200);
    expect(body.bloodGroup).toBeNull();
  });

  const erase = (scope: ErasureScope) =>
    t.prisma.$transaction((tx) => t.app.get(ConsentEraser).erase(tx, 'HEALTH_DATA', scope));
  const fields = async (childId: string) => {
    const child = await t.prisma.child.findUniqueOrThrow({ where: { id: childId } });
    return [child.bloodGroupEnc, child.bloodGroupSetAt, child.notesEnc, child.notesSetAt];
  };

  it('erases an old value although the child changed and its setter still has consent', async () => {
    const w = await familyWorld(t);
    const second = client(t, w.second);
    await second.put(`${w.child}/blood-group`, { bloodGroup: 'A+' }).expect(200);
    await second.put(`${w.child}/notes`, { notes: 'before' }).expect(200);
    const createdBefore = new Date();
    await client(t, w.owner).patch(w.child, { firstName: 'Renamed' }).expect(200);
    await erase({ familyId: w.familyId, all: true, createdBefore });
    expect(await fields(w.childId)).toEqual([null, null, null, null]);
  });

  it('keeps what was created or set after the withdrawal moment', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    await fill(w, w.owner);
    await owner.put(`${w.child}/notes`, { notes: 'before' }).expect(200);
    const createdBefore = new Date();
    const late = await seedAllergy(t, w, w.owner.userId, 'late');
    await owner.put(`${w.child}/blood-group`, { bloodGroup: 'O+' }).expect(200);

    await erase({ familyId: w.familyId, consentUserId: w.owner.userId, createdBefore });
    expect(await t.prisma.allergy.findMany({ where: { familyId: w.familyId } })).toMatchObject([
      { id: late },
    ]);
    const [blood, bloodSetAt, notes, notesSetAt] = await fields(w.childId);
    expect([blood, bloodSetAt]).not.toContain(null);
    expect([notes, notesSetAt]).toEqual([null, null]);
  });

  it('stamps a value when it is set and drops the stamp when it is cleared', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const started = Date.now();
    await owner.put(`${w.child}/notes`, { notes: 'x' }).expect(200);
    const [, , , setAt] = await fields(w.childId);
    expect((setAt as Date).getTime()).toBeGreaterThanOrEqual(started);
    await owner.put(`${w.child}/notes`, { notes: null }).expect(200);
    expect(await fields(w.childId)).toEqual([null, null, null, null]);
  });

  it('leaves no row behind when writes race with it', async () => {
    for (let round = 0; round < 8; round += 1) {
      const w = await familyWorld(t);
      const owner = client(t, w.owner);
      const writes = [
        owner.post(`${w.child}/allergies`, { allergen: 'race' }),
        owner.post(`${w.child}/visits`, { visitOn: '2026-01-01' }),
        owner.put(`${w.child}/notes`, { notes: 'race' }),
      ];
      const [withdrawal, ...results] = await Promise.all([withdraw(w, w.owner), ...writes]);
      expect(withdrawal.status).toBe(200);
      for (const { status } of results) expect([200, 201, 409]).toContain(status);
      expect(await rows(w.familyId)).toEqual(none);
      const child = await t.prisma.child.findUniqueOrThrow({ where: { id: w.childId } });
      expect(child.notesEnc).toBeNull();
    }
  });
});

describe('child purge', () => {
  it('removes the data of that child only and releases its photo', async () => {
    const w = await familyWorld(t);
    const other = await familyWorld(t);
    for (const each of [w, other]) {
      await fill(each, each.owner);
      await seedPhoto(t, each);
      await seedContact(t, each.familyId, { childId: each.childId });
      await client(t, each.owner).post(`${each.child}/emergency-links`).expect(201);
    }
    await seedContact(t, w.familyId);
    await seedDoctor(t, w.familyId);
    await t.prisma.$transaction((tx) =>
      t.app.get(ChildPurger).run(tx, { familyId: w.familyId, childId: w.childId }),
    );
    expect(await rows(w.familyId)).toEqual(none);
    const where = { familyId: w.familyId };
    expect(await t.prisma.emergencyContact.count({ where })).toBe(1);
    expect(await t.prisma.emergencyLink.count({ where })).toBe(0);
    expect(await t.prisma.storedFile.findFirstOrThrow({ where })).toMatchObject({
      status: 'DELETING',
    });
    expect(await t.prisma.family.findUniqueOrThrow({ where: { id: w.familyId } })).toMatchObject({
      storageBytes: 0n,
    });
    expect((await rows(other.familyId)).visits).toBe(1);
    await t.prisma.child.delete({ where: { id: w.childId } });
  });
});

describe('at rest', () => {
  it('stores no typed text in any column', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const secret = (name: string) => `Zq7${name}`;
    await owner.patch(w.child, { firstName: secret('First'), lastName: secret('Last') });
    await owner.put(`${w.child}/notes`, { notes: secret('Notes') }).expect(200);
    await owner
      .post(`${w.child}/allergies`, {
        allergen: secret('Allergen'),
        reaction: secret('Reaction'),
        action: secret('Action'),
      })
      .expect(201);
    await owner
      .post(`${w.child}/medications`, {
        name: secret('Med'),
        dosage: secret('Dose'),
        note: secret('MedNote'),
      })
      .expect(201);
    await owner.post(`${w.child}/conditions`, { text: secret('Condition') }).expect(201);
    const { body: doctor } = await owner
      .post(`${w.base}/doctors`, {
        name: secret('Doctor'),
        specialty: secret('Specialty'),
        clinic: secret('Clinic'),
        phone: '+48 711 222 333',
        address: secret('Address'),
      })
      .expect(201);
    await owner
      .post(`${w.child}/visits`, {
        visitOn: '2026-01-01',
        doctorId: doctor.id,
        reason: secret('Reason'),
        prescriptions: secret('Prescription'),
      })
      .expect(201);
    await owner
      .post(`${w.base}/emergency-contacts`, {
        name: secret('Contact'),
        relationKey: 'mother',
        phone: '+48 799 888 777',
      })
      .expect(201);
    const { body: link } = await owner.post(`${w.child}/emergency-links`).expect(201);
    expect(await plaintextHits(t, ['Zq7', '711 222 333', '799 888 777', link.token])).toEqual([]);
  });
});
