import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { type Role } from '@kp/shared';
import { type Request } from 'express';

export interface AuthContext {
  userId: string;
  sessionId: string;
  kind: 'MOBILE' | 'WEB';
}

export interface MembershipContext {
  id: string;
  familyId: string;
  role: Role;
  isOwner: boolean;
  version: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    auth?: AuthContext;
    membership?: MembershipContext;
  }
}

/** Set by the guard on `@Authenticated` and `@Policy` routes. */
export const CurrentAuth = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().auth,
);

/** Set by the guard on `@Policy` routes. */
export const CurrentMembership = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<Request>().membership,
);

export const isUnsafeMethod = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method);
