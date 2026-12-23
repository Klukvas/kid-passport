import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { from, mergeMap, type Observable } from 'rxjs';
import { AuditService } from '../audit/audit.service.js';
import { AccessHeader } from '../authz/access-header.service.js';
import { DECLARATIONS, type Declaration } from '../authz/declarations.js';
import { isUnsafeMethod } from './request.js';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(
    private readonly accessHeader: AccessHeader,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const [declaration] =
      (Reflect.getMetadata(DECLARATIONS, context.getHandler()) as Declaration[]) ?? [];
    // Set before the handler too: a handler that streams sends the headers itself.
    return from(this.accessHeader.apply(request, response)).pipe(
      mergeMap(() => next.handle()),
      mergeMap(async (body: unknown) => {
        const { auth, membership } = request;
        if (declaration?.type === 'policy' && declaration.audit && auth && membership) {
          await this.audit.recordView({
            familyId: membership.familyId,
            // As written in the database: the id is part of the key that folds repeated views.
            childId: (request.params.childId as string | undefined)?.toLowerCase(),
            actorUserId: auth.userId,
            actorRole: membership.role,
            target: declaration.audit,
          });
        }
        // The handler may have changed memberships.
        if (isUnsafeMethod(request.method)) await this.accessHeader.apply(request, response);
        return body;
      }),
    );
  }
}
