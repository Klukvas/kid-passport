import {
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { type Request } from 'express';
import { mergeMap, type Observable } from 'rxjs';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { describeError } from '../../core/logging/redact.js';
import { isUnsafeMethod } from '../../core/http/request.js';

/** Routes whose changes move reminders: events, calendar, children, preferences, zone, device. */
export const MOVES_REMINDERS =
  /^\/v1\/(me(\/devices\/current)?$|families(\/:familyId(\/(children|reminders|consents|leave|members|invites)\b.*)?)?$|invites\/accept$)/;

/** Changes of one scope within this window share a job, so bursts do not fill the queue. */
const COALESCE_MS = 10_000;

/** Plans again right after a change; the hourly run catches whatever this misses. */
@Injectable()
export class ReplanInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Reminders');

  constructor(private readonly jobs: JobsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const path = (request.route as { path?: string } | undefined)?.path ?? '';
    if (!isUnsafeMethod(request.method) || !MOVES_REMINDERS.test(path)) return next.handle();
    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        const familyId = request.membership?.familyId;
        const userId = request.auth?.userId;
        const payload: Record<string, string> | undefined = familyId
          ? { familyId }
          : userId
            ? { userId }
            : undefined;
        if (payload) {
          try {
            await this.request(payload);
          } catch (error) {
            // The change is committed: it must not be reported as failed.
            this.logger.error(describeError(error));
          }
        }
        return body;
      }),
    );
  }

  private request(payload: Record<string, string>): Promise<void> {
    // Due when the window closes, after every change that shares the job.
    const runAt = new Date((Math.floor(Date.now() / COALESCE_MS) + 1) * COALESCE_MS);
    return this.jobs.enqueue({
      kind: 'reminders.plan',
      dedupeKey: `reminders.plan:change:${Object.values(payload).join(':')}:${runAt.getTime()}`,
      payload,
      runAt,
    });
  }
}
