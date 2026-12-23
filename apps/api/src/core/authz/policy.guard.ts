import { Injectable, type CanActivate, type ExecutionContext, type Type } from '@nestjs/common';
import { can, idSchema, type Permission } from '@kp/shared';
import { type Request } from 'express';
import { Csrf } from '../auth/csrf.js';
import { SessionAuth } from '../auth/session-auth.service.js';
import { ApiError } from '../http/errors.js';
import { isUnsafeMethod, type AuthContext } from '../http/request.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { planModes, type Declaration } from './declarations.js';
import { PlanService } from './plan.service.js';
import { declarationProblem, describeRoute } from './routes.js';

type PolicyDeclaration = Extract<Declaration, { type: 'policy' }>;

/** Writes that an archived child still allows: export, deletion and the emergency link. */
const ARCHIVED_WRITES: ReadonlySet<Permission> = new Set([
  'export.manage',
  'child.delete',
  'emergencyLink.manage',
]);

/** Registered globally: a route without a complete declaration answers 403. */
@Injectable()
export class PolicyGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionAuth,
    private readonly csrf: Csrf,
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const route = describeRoute(
      context.getClass() as Type,
      context.getHandler() as (...args: never) => unknown,
    );
    if (!route || declarationProblem(route)) throw new ApiError('FORBIDDEN');
    const declaration = route.declarations[0]!;
    if (declaration.type === 'public' || declaration.type === 'webhook') return true;

    const request = context.switchToHttp().getRequest<Request>();
    const auth = await this.sessions.authenticate(request);
    if (!auth) throw new ApiError('UNAUTHENTICATED');
    request.auth = auth;
    if (auth.kind === 'WEB' && isUnsafeMethod(request.method)) {
      this.csrf.assertRequest(request, auth.sessionId);
    }
    if (declaration.type === 'policy') await this.authorize(request, auth, declaration);
    return true;
  }

  private async authorize(request: Request, auth: AuthContext, policy: PolicyDeclaration) {
    const familyId = idParam(request, 'familyId');
    const membership = await this.prisma.membership.findFirst({
      where: {
        userId: auth.userId,
        familyId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        family: { status: { not: 'PURGING' } },
      },
      select: { id: true, familyId: true, role: true, isOwner: true, version: true },
    });
    // Someone else's family and a family that does not exist look the same.
    if (!membership) throw new ApiError('NOT_FOUND');
    if (!can(membership, policy.permission)) throw new ApiError('FORBIDDEN');
    request.membership = membership;

    const childId = request.params.childId === undefined ? undefined : idParam(request, 'childId');
    if (childId) await this.checkChild(request.method, familyId, childId, policy);

    const modes = planModes(policy);
    const restricted = policy.safety || modes.some((mode) => mode !== 'ANY');
    if (restricted && isUnsafeMethod(request.method) && request.method !== 'DELETE') {
      await this.plans.assert(familyId, {
        operation: request.method === 'POST' ? 'create' : 'update',
        plan: modes,
        safety: policy.safety,
        childId,
      });
    }
  }

  private async checkChild(
    method: string,
    familyId: string,
    childId: string,
    policy: PolicyDeclaration,
  ): Promise<void> {
    const child = await this.prisma.child.findFirst({
      where: { id: childId, familyId },
      select: { status: true },
    });
    if (!child || child.status === 'PURGING') throw new ApiError('NOT_FOUND');
    if (child.status === 'DELETION_PENDING' && !policy.deletedChild) {
      throw new ApiError('NOT_FOUND');
    }
    if (
      child.status === 'ARCHIVED' &&
      isUnsafeMethod(method) &&
      method !== 'DELETE' &&
      !policy.permission.endsWith('.read') &&
      !ARCHIVED_WRITES.has(policy.permission)
    ) {
      throw new ApiError('CHILD_READ_ONLY');
    }
  }
}

function idParam(request: Request, name: string): string {
  const parsed = idSchema.safeParse(request.params[name]);
  if (!parsed.success) throw new ApiError('NOT_FOUND');
  return parsed.data.toLowerCase();
}
