import { Controller, Delete, Get, Post } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Authenticated, Policy, Public, Webhook } from '../../src/core/authz/declarations.js';
import { declarationProblem, listRoutes } from '../../src/core/authz/routes.js';
import { startApp, type TestApp } from '../helpers/app.js';

@Controller('declared-fixture')
class Broken {
  @Get('undeclared')
  undeclared() {
    return 'leak';
  }

  @Public('  ')
  @Get('empty-reason')
  emptyReason() {
    return 'leak';
  }

  @Webhook('creem', '')
  @Post('webhook-without-reason')
  webhookWithoutReason() {
    return 'leak';
  }

  @Authenticated()
  @Post('no-plan')
  authenticatedWithoutPlan() {
    return 'leak';
  }

  @Public('two declarations')
  @Authenticated()
  @Get('twice')
  twice() {
    return 'leak';
  }
}

@Controller('families/:familyId')
class BrokenFamily {
  @Policy('child.write')
  @Post('no-plan')
  noPlan() {
    return 'leak';
  }

  @Policy('child.write', { plan: 'RW' })
  @Delete('children/:childId')
  deleteWithPlan() {
    return 'leak';
  }

  @Policy('child.read')
  @Get('children/:id')
  wrongChildParameter() {
    return 'leak';
  }

  @Policy('child.write', { plan: 'RW' })
  @Post('no-child')
  writableWithoutChild() {
    return 'leak';
  }

  @Authenticated()
  @Get('no-policy')
  familyRouteWithoutPolicy() {
    return 'leak';
  }
}

describe('route declarations', () => {
  let real: TestApp;
  let broken: TestApp;

  beforeAll(async () => {
    real = await startApp();
    broken = await startApp({ controllers: [Broken, BrokenFamily] });
  });
  afterAll(async () => {
    await real.close();
    await broken.close();
  });

  it('every route of the application is declared completely', () => {
    const routes = listRoutes(real.app);
    expect(routes.map((r) => r.path)).toContain('/health');
    const problems = routes.flatMap((r) => {
      const problem = declarationProblem(r);
      return problem ? [`${r.controller}.${r.handler}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it('finds every kind of incomplete declaration', () => {
    const found = Object.fromEntries(
      listRoutes(broken.app)
        .filter((r) => r.controller.startsWith('Broken'))
        .map((r) => [r.handler, declarationProblem(r)]),
    );
    expect(found).toEqual({
      undeclared: 'no access declaration',
      emptyReason: 'a reason is required',
      webhookWithoutReason: 'a reason is required',
      authenticatedWithoutPlan: 'a plan mode is required',
      twice: 'more than one access declaration',
      noPlan: 'a plan mode is required',
      deleteWithPlan: 'DELETE accepts only ANY',
      wrongChildParameter: 'the child parameter must be :childId',
      writableWithoutChild: 'RW and safety need :childId in the path',
      familyRouteWithoutPolicy: 'family and child routes need @Policy',
    });
  });

  it('the guard answers 403 to all of them', async () => {
    for (const route of listRoutes(broken.app).filter((r) => r.controller.startsWith('Broken'))) {
      const path = `/v1${route.path.replace(/:\w+/g, '00000000-0000-4000-8000-000000000000')}`;
      const method = route.method.toLowerCase() as 'get' | 'post' | 'delete';
      const response = await request(broken.server)[method](path);
      expect(response.status, route.handler).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
  });
});
