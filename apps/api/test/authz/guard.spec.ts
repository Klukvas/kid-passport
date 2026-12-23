import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { childParamsSchema, consentListSchema } from '@kp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Csrf } from '../../src/core/auth/csrf.js';
import { SESSION_COOKIE } from '../../src/core/auth/cookie.js';
import { Authenticated, Policy } from '../../src/core/authz/declarations.js';
import { serialize } from '../../src/core/http/serialize.js';
import { zod } from '../../src/core/http/zod.pipe.js';
import { startApp, type TestApp } from '../helpers/app.js';
import {
  addMember,
  createChild,
  createFamily,
  createSession,
  createUser,
  later,
} from '../helpers/factories.js';

const ok = { ok: true };

@Controller('families/:familyId')
class Fixture {
  @Policy('family.read')
  @Get()
  read() {
    return ok;
  }

  @Policy('family.write', { plan: 'ANY' })
  @Patch()
  write(@Body(zod(z.strictObject({ name: z.string().max(3, 'too_long') }))) body: unknown) {
    return body;
  }

  @Policy('gifts.write', { plan: 'ANY', feature: 'gifts' })
  @Post('paid')
  paid() {
    return ok;
  }

  @Policy('child.read', { audit: 'profile' })
  @Get('children/:childId')
  child(@Param(zod(childParamsSchema)) params: unknown) {
    return params;
  }

  @Policy('child.write', { plan: 'RW' })
  @Patch('children/:childId')
  updateChild() {
    return ok;
  }

  @Policy('allergies.write', { plan: 'ANY', safety: true })
  @Post('children/:childId/allergies')
  addAllergy() {
    return ok;
  }

  @Policy('health.write', { plan: 'ANY' })
  @Put('children/:childId/blood-group')
  bloodGroup() {
    return ok;
  }

  @Policy('allergies.write', { plan: 'ANY' })
  @Delete('children/:childId/allergies')
  removeAllergy() {
    return ok;
  }

  @Policy('documents.read', { plan: 'ANY' })
  @Post('children/:childId/download-token')
  downloadToken() {
    return ok;
  }

  @Policy('export.manage', { plan: 'ANY' })
  @Post('children/:childId/export')
  exportChild() {
    return ok;
  }

  @Policy('child.delete', { plan: 'ANY', deletedChild: true })
  @Post('children/:childId/restore')
  restore() {
    return ok;
  }

  @Policy('family.read')
  @Get('leaky')
  leaky() {
    return serialize(consentListSchema, { consents: [], secret: 'x' } as never);
  }

  @Policy('family.read')
  @Get('broken')
  broken() {
    throw new Error('row 7 of person@test.example');
  }
}

@Controller('fixture')
class Self {
  @Authenticated({ plan: 'ANY' })
  @Post()
  post() {
    return ok;
  }
}

let t: TestApp;
let family: string;
let other: string;
let children: { first: string; second: string; archived: string; pending: string; purging: string };
let parent: { userId: string; token: string };
let relative: { userId: string; token: string };

async function person(role?: 'PARENT' | 'RELATIVE') {
  const userId = await createUser(t.prisma);
  if (role) await addMember(t.prisma, family, userId, role, { isOwner: role === 'PARENT' });
  const { token } = await createSession(t.prisma, userId);
  return { userId, token };
}

const as = (
  who: { token: string },
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path = '',
) =>
  request(t.server)
    [method](`/v1/families/${family}${path}`)
    .set('Authorization', `Bearer ${who.token}`);

beforeAll(async () => {
  t = await startApp({ controllers: [Fixture, Self] });
  family = await createFamily(t.prisma);
  other = await createFamily(t.prisma);
  const at = (n: number) => ({ createdAt: new Date(2026, 0, n) });
  children = {
    first: await createChild(t.prisma, family, at(1)),
    second: await createChild(t.prisma, family, at(2)),
    archived: await createChild(t.prisma, family, { ...at(3), status: 'ARCHIVED' }),
    pending: await createChild(t.prisma, family, { ...at(4), status: 'DELETION_PENDING' }),
    purging: await createChild(t.prisma, family, { ...at(5), status: 'PURGING' }),
  };
  parent = await person('PARENT');
  relative = await person('RELATIVE');
});
afterAll(() => t.close());

describe('membership', () => {
  it('answers 200, 403 and 404 with the current memberships in X-KP-Access', async () => {
    const expected = `${family}:1:PARENT`;
    await as(parent, 'get').expect(200).expect('X-KP-Access', expected);
    await as(relative, 'patch')
      .send({ name: 'a' })
      .expect(403)
      .expect('X-KP-Access', `${family}:1:RELATIVE`);
    await request(t.server)
      .get(`/v1/families/${other}`)
      .set('Authorization', `Bearer ${parent.token}`)
      .expect(404)
      .expect('X-KP-Access', expected);
    await as(parent, 'get', '/no-such-route').expect(404).expect('X-KP-Access', expected);
    await as(parent, 'patch')
      .set('Content-Type', 'application/json')
      .send('{broken')
      .expect(400)
      .expect('X-KP-Access', expected);
    await as(parent, 'get', '/broken').expect(500).expect('X-KP-Access', expected);
  });

  it('says "none" without memberships and nothing without a session', async () => {
    const stranger = await person();
    await request(t.server)
      .post('/v1/fixture')
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(201)
      .expect('X-KP-Access', 'none');
    const anonymous = await request(t.server).get(`/v1/families/${family}`).expect(401);
    expect(anonymous.headers['x-kp-access']).toBeUndefined();
    const health = await request(t.server).get('/v1/health').expect(200);
    expect(health.headers['x-kp-access']).toBeUndefined();
  });

  it('treats an expired nanny like a stranger', async () => {
    const userId = await createUser(t.prisma);
    await addMember(t.prisma, family, userId, 'NANNY', { expiresAt: later(-1000) });
    const { token } = await createSession(t.prisma, userId);
    await as({ token }, 'get').expect(404).expect('X-KP-Access', 'none');
  });
});

describe('errors', () => {
  it('uses one format with a request id', async () => {
    const response = await as(parent, 'patch').send({ name: 'long name', extra: 1 }).expect(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION',
        requestId: response.headers['x-request-id'],
        fields: [
          { path: 'name', code: 'too_long' },
          { path: 'extra', code: 'invalid' },
        ],
      },
    });
    const missing = await as(parent, 'patch').send({}).expect(400);
    expect(missing.body.error.fields).toEqual([{ path: 'name', code: 'required' }]);
  });

  it('hides the cause of an internal error', async () => {
    const response = await as(parent, 'get', '/broken').expect(500);
    expect(response.body).toEqual({
      error: { code: 'INTERNAL', requestId: response.headers['x-request-id'] },
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('does not let undeclared response fields out', async () => {
    const response = await as(parent, 'get', '/leaky').expect(200);
    expect(response.body).toEqual({ consents: [] });
  });
});

describe('plan', () => {
  it('needs the family plan for FAM', async () => {
    const response = await as(parent, 'post', '/paid').expect(402);
    expect(response.body.error.code).toBe('PLAN_REQUIRED');
  });

  it('keeps only the active child writable on the free plan, except safety data', async () => {
    await as(parent, 'patch', `/children/${children.first}`).expect(200);
    const denied = await as(parent, 'patch', `/children/${children.second}`).expect(402);
    expect(denied.body.error.code).toBe('CHILD_READ_ONLY');
    await as(parent, 'post', `/children/${children.second}/allergies`).expect(201);
  });
});

describe('child status', () => {
  const writes = (childId: string) => [
    as(parent, 'patch', `/children/${childId}`),
    as(parent, 'post', `/children/${childId}/allergies`),
    // Declared ANY: only the central check stops it.
    as(parent, 'put', `/children/${childId}/blood-group`),
  ];

  it('lets an archived child be read, deleted and exported, nothing else', async () => {
    const path = `/children/${children.archived}`;
    for (const response of await Promise.all(writes(children.archived))) {
      expect(response.status).toBe(402);
      expect(response.body.error.code).toBe('CHILD_READ_ONLY');
    }
    await as(parent, 'get', path).expect(200);
    await as(parent, 'post', `${path}/download-token`).expect(201);
    await as(parent, 'delete', `${path}/allergies`).expect(200);
    await as(parent, 'post', `${path}/export`).expect(201);
  });

  it('hides a child waiting for deletion or being purged', async () => {
    for (const childId of [children.pending, children.purging]) {
      const path = `/children/${childId}`;
      const responses = await Promise.all([
        ...writes(childId),
        as(parent, 'get', path),
        as(parent, 'delete', `${path}/allergies`),
        as(parent, 'post', `${path}/download-token`),
        as(parent, 'post', `${path}/export`),
      ]);
      expect(responses.map((r) => r.status)).toEqual(responses.map(() => 404));
    }
  });

  it('lets the declared lifecycle route reach a pending child, not a purging one', async () => {
    await as(parent, 'post', `/children/${children.pending}/restore`).expect(201);
    await as(parent, 'post', `/children/${children.purging}/restore`).expect(404);
  });

  it('answers 404 for a child of another family', async () => {
    const foreign = await createChild(t.prisma, other);
    await as(parent, 'get', `/children/${foreign}`).expect(404);
    await as(parent, 'patch', `/children/${foreign}`).expect(404);
    await as(parent, 'get', `/children/${randomUUID()}`).expect(404);
    await as(parent, 'get', '/children/not-an-id').expect(404);
  });

  it('records a successful view once per window, and no failed one', async () => {
    const where = { familyId: family, action: 'SECTION_VIEWED' as const };
    await t.prisma.$executeRaw`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_change`;
    await t.prisma.auditLog.deleteMany({ where });
    await t.prisma.$executeRaw`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_change`;
    await as(parent, 'get', `/children/${children.first}`).expect(200);
    await as(parent, 'get', `/children/${children.first}`).expect(200);
    await as(parent, 'get', `/children/${children.pending}`).expect(404);
    const rows = await t.prisma.auditLog.findMany({ where });
    expect(rows.map((r) => [r.childId, r.actorUserId, r.target])).toEqual([
      [children.first, parent.userId, 'profile'],
    ]);
  });
});

describe('sessions', () => {
  const get = (token: string) =>
    request(t.server).get(`/v1/families/${family}`).set('Authorization', `Bearer ${token}`);

  it('tells apart unknown, expired and revoked tokens', async () => {
    const code = async (token: string) => (await get(token).expect(401)).body.error.code;
    const userId = await createUser(t.prisma);
    const expired = await createSession(t.prisma, userId, { accessExpiresAt: later(-1000) });
    const revoked = await createSession(t.prisma, userId, { revokedAt: new Date() });
    const web = await createSession(t.prisma, userId, { kind: 'WEB' });
    expect(await code('x'.repeat(43))).toBe('UNAUTHENTICATED');
    expect(await code(web.token)).toBe('UNAUTHENTICATED');
    expect(await code(expired.token)).toBe('ACCESS_TOKEN_EXPIRED');
    expect(await code(revoked.token)).toBe('SESSION_REVOKED');
  });

  it('confirms the refresh token on the first use of its access token', async () => {
    const session = await createSession(t.prisma, parent.userId);
    const id = randomUUID();
    await t.prisma.refreshToken.create({
      data: { id, sessionId: session.id, tokenHash: new Uint8Array([9, 9, 9]) },
    });
    await get(session.token).expect(200);
    const token = await t.prisma.refreshToken.findUniqueOrThrow({ where: { id } });
    expect(token.confirmedAt).not.toBeNull();
  });

  it('protects cookie requests with the CSRF token and the origin', async () => {
    const web = await createSession(t.prisma, parent.userId, { kind: 'WEB' });
    const csrf = t.app.get(Csrf).tokenFor(web.id);
    const patch = (headers: Record<string, string>) =>
      request(t.server)
        .patch(`/v1/families/${family}`)
        .set({ Cookie: `${SESSION_COOKIE}=${web.token}`, ...headers })
        .send({ name: 'a' });
    const origin = 'https://web.test';
    await patch({}).expect(403);
    await patch({ Origin: origin }).expect(403);
    await patch({ 'X-CSRF-Token': csrf }).expect(403);
    await patch({ Origin: 'https://evil.test', 'X-CSRF-Token': csrf }).expect(403);
    await patch({ Origin: origin, 'X-CSRF-Token': 'wrong' }).expect(403);
    const response = await patch({ Origin: origin, 'X-CSRF-Token': csrf }).expect(200);
    expect(response.headers['x-kp-access']).toBeUndefined();
    // A bad bearer header is not rescued by a good cookie.
    await patch({ Authorization: 'Bearer nothing-like-a-token' }).expect(401);
  });
});
