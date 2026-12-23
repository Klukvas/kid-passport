import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { ACCESS_HEADER } from '@kp/shared';
import { type Request, type Response } from 'express';
import { from, mergeMap, type Observable } from 'rxjs';
import { AuditService } from '../audit/audit.service.js';
import { AccessHeader } from '../authz/access-header.service.js';
import { DECLARATIONS, type Declaration } from '../authz/declarations.js';
import { captureSignal } from '../monitoring/monitoring.js';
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
        if (isUnsafeMethod(request.method)) await this.refreshHeader(request, response);
        return body;
      }),
    );
  }

  /**
   * The write is committed: an error here would make the client repeat it. The header from before
   * the handler may be out of date and make the device erase a family it has just got; without a
   * header it erases nothing, and the next response brings a new one.
   */
  private async refreshHeader(request: Request, response: Response): Promise<void> {
    try {
      await this.accessHeader.apply(request, response);
    } catch {
      response.removeHeader(ACCESS_HEADER);
      captureSignal('access_header_missing');
    }
  }
}
