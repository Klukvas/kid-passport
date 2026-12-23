import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, newEmail, requestCode, verify } from '../helpers/auth.js';
import { createPerson } from '../helpers/family.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const child = { firstName: 'Test', birthDate: '2022-01-01' };
const fields = (response: request.Response) => response.body.error?.fields;
const invalid = (path: string) => [{ path, code: 'invalid' }];

describe('control characters in free text', () => {
  it.each(['a\u0000b', 'a\u0007b', 'a\nb', 'a\u0085b'])('are refused: %j', async (value) => {
    const person = await createPerson(t);
    for (const field of ['name', 'displayName']) {
      const response = await request(t.server)
        .post('/v1/families')
        .set(bearer(person.token))
        .send({ [field]: value, child })
        .expect(400);
      expect(fields(response)).toEqual(invalid(field));
    }
    const token = await request(t.server)
      .put('/v1/me/devices/current')
      .set(bearer(person.token))
      .send({ platform: 'ios', expoPushToken: value })
      .expect(400);
    expect(fields(token)).toEqual(invalid('expoPushToken'));
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    const label = await verify(t, { challengeId, email, code, deviceLabel: value }).expect(400);
    expect(fields(label)).toEqual(invalid('deviceLabel'));
  });

  it('refuses NUL in a child name', async () => {
    const person = await createPerson(t);
    const response = await request(t.server)
      .post('/v1/families')
      .set(bearer(person.token))
      .send({ child: { ...child, firstName: 'a\u0000b' } })
      .expect(400);
    expect(fields(response)).toEqual(invalid('child.firstName'));
  });
});
