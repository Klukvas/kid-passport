import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { createPerson, type Person } from '../helpers/family.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const create = (who: Person, body: object) =>
  request(t.server).post('/v1/families').set(bearer(who.token)).send(body);
const child = { firstName: 'Соломія', lastName: 'Тестова', birthDate: '2022-04-10' };

describe('creating a family', () => {
  it('stores family, owner, key and child together, names encrypted', async () => {
    const person = await createPerson(t);
    const { body } = await create(person, {
      name: 'Наша родина',
      displayName: 'Мама',
      child,
    }).expect(201);
    expect(body.family).toMatchObject({ name: 'Наша родина', role: 'PARENT', isOwner: true });
    expect(body.child).toMatchObject({ ...child, writable: true, bloodGroup: null, notes: null });

    const stored = await t.prisma.family.findUniqueOrThrow({
      where: { id: body.family.id },
      include: { key: true, memberships: true, children: true },
    });
    expect(stored.key).not.toBeNull();
    expect(stored.memberships).toHaveLength(1);
    expect(stored.children).toHaveLength(1);
    const bytes = [
      stored.nameEnc!,
      stored.memberships[0]!.displayNameEnc!,
      stored.children[0]!.firstNameEnc,
      stored.children[0]!.lastNameEnc!,
    ].map((value) => Buffer.from(value).toString('utf8'));
    for (const text of bytes) expect(text).not.toMatch(/родина|Мама|Соломія|Тестова/);
  });

  it('works without a family name', async () => {
    const { body } = await create(await createPerson(t), { child }).expect(201);
    expect(body.family.name).toBeNull();
  });

  it('creates one family for a double submission, a second one for another child', async () => {
    const person = await createPerson(t);
    const [one, two] = await Promise.all([create(person, { child }), create(person, { child })]);
    expect([one.status, two.status]).toEqual([201, 201]);
    expect(two.body.family.id).toBe(one.body.family.id);
    expect(two.body.child.id).toBe(one.body.child.id);
    expect(await t.prisma.membership.count({ where: { userId: person.userId } })).toBe(1);
    const other = await create(person, { child: { ...child, firstName: 'Інша' } }).expect(201);
    expect(other.body.family.id).not.toBe(one.body.family.id);
  });

  it('reports field errors and writes nothing', async () => {
    const person = await createPerson(t);
    const response = await create(person, {
      child: { firstName: ' ', birthDate: '2090-01-01' },
    }).expect(400);
    expect(response.body.error.fields).toEqual([
      { path: 'child.firstName', code: 'required' },
      { path: 'child.birthDate', code: 'date_in_future' },
    ]);
    expect(await t.prisma.membership.count({ where: { userId: person.userId } })).toBe(0);
  });
});

describe('family settings', () => {
  it('reads, renames and clears the name', async () => {
    const person = await createPerson(t);
    const { body } = await create(person, { name: 'A', child }).expect(201);
    const path = `/v1/families/${body.family.id}`;
    const patch = (data: object) =>
      request(t.server).patch(path).set(bearer(person.token)).send(data);
    expect((await patch({ name: 'B', displayName: 'Тато' }).expect(200)).body.name).toBe('B');
    expect((await patch({}).expect(200)).body.name).toBe('B');
    expect((await patch({ name: null }).expect(200)).body.name).toBeNull();
    const read = await request(t.server).get(path).set(bearer(person.token)).expect(200);
    expect(read.body).toEqual({ ...body.family, name: null });
  });
});
