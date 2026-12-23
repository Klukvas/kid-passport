import { Controller, Delete, Get, Patch, Post } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Policy } from '../../src/core/authz/declarations.js';
import { declarationProblem, listRoutes } from '../../src/core/authz/routes.js';
import { startApp, type TestApp } from '../helpers/app.js';
import {
  addMember,
  createChild,
  createFamily,
  createSession,
  createUser,
} from '../helpers/factories.js';

@Controller('families/:familyId/children/:childId/rules')
class Rules {
  @Policy('emergencyLink.manage', { plan: 'ANY' })
  @Post('link')
  link() {
    return {};
  }

  @Policy('documents.write', { plan: 'ANY', audit: 'documents' })
  @Post('download')
  download() {
    return {};
  }

  @Policy('documents.write', { plan: 'ANY', audit: 'documents' })
  @Patch('patched')
  patched() {
    return {};
  }

  @Policy('documents.write', { plan: 'ANY', audit: 'documents' })
  @Delete('deleted')
  deleted() {
    return {};
  }

  @Policy('documents.write', { audit: 'documents' })
  @Get('read')
  read() {
    return {};
  }
}

let t: TestApp;
let family: string;
let token: string;

beforeAll(async () => {
  t = await startApp({ controllers: [Rules] });
  family = await createFamily(t.prisma);
  const user = await createUser(t.prisma);
  await addMember(t.prisma, family, user, 'PARENT', { isOwner: true });
  token = (await createSession(t.prisma, user)).token;
});
afterAll(() => t.close());

const post = (childId: string, path: string) =>
  request(t.server)
    .post(`/v1/families/${family}/children/${childId}/rules/${path}`)
    .set('Authorization', `Bearer ${token}`);

describe('guard rules', () => {
  it('lets the emergency link of an archived child be issued', async () => {
    const child = await createChild(t.prisma, family, { status: 'ARCHIVED' });
    await post(child, 'link').expect(201);
    await post(child, 'download').expect(402);
  });

  it('records an audited POST', async () => {
    const child = await createChild(t.prisma, family);
    await post(child, 'download').expect(201);
    expect(await t.prisma.auditLog.findMany({ where: { childId: child } })).toMatchObject([
      { action: 'SECTION_VIEWED', target: 'documents' },
    ]);
  });

  it('refuses audit on methods that only change data', () => {
    const problems = Object.fromEntries(
      listRoutes(t.app)
        .filter((route) => route.controller === 'Rules')
        .map((route) => [route.handler, declarationProblem(route)]),
    );
    expect(problems).toEqual({
      link: null,
      download: null,
      read: null,
      patched: 'audit records reads: only GET and POST',
      deleted: 'audit records reads: only GET and POST',
    });
  });
});
