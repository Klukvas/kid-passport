import {
  Catch,
  HttpException,
  Injectable,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ERROR_STATUS, type ErrorCode } from '@kp/shared';
import { type Request, type Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { SessionAuth } from '../auth/session-auth.service.js';
import { AccessHeader } from '../authz/access-header.service.js';
import { describeError } from '../logging/redact.js';
import { captureError, captureSignal } from '../monitoring/monitoring.js';
import { isDatabaseBusy } from '../prisma/prisma.service.js';
import { ApiError } from './errors.js';

const BUSY_RETRY_SECONDS = 5;

const BY_STATUS: Partial<Record<number, ErrorCode>> = {
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'FILE_TOO_LARGE',
  415: 'FILE_TYPE',
  429: 'RATE_LIMITED',
};

function toApiError(exception: unknown): ApiError {
  if (exception instanceof ApiError) return exception;
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2002') return new ApiError('CONFLICT');
    if (exception.code === 'P2025') return new ApiError('NOT_FOUND');
  }
  // A lock or a full pool, in the guard as well as in a handler: worth another try soon.
  if (isDatabaseBusy(exception)) {
    captureSignal('database_busy');
    return new ApiError('UNAVAILABLE', { retryAfterSeconds: BUSY_RETRY_SECONDS });
  }
  // Framework and body-parser errors carry a status.
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : (exception as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new ApiError(BY_STATUS[status] ?? 'VALIDATION');
  }
  return new ApiError('INTERNAL');
}

@Catch()
@Injectable()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  constructor(
    private readonly accessHeader: AccessHeader,
    private readonly sessions: SessionAuth,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const request = host.switchToHttp().getRequest<Request>();
    const response = host.switchToHttp().getResponse<Response>();
    const error = toApiError(exception);
    const requestId = request.requestId ?? 'unknown';

    if (error.code === 'INTERNAL') {
      this.logger.error(`request ${requestId}: ${describeError(exception)}`);
      captureError(exception, { requestId, route: request.route?.path, code: error.code });
    }
    // A stream that fails half-way must look incomplete to the client.
    if (response.headersSent) {
      response.destroy();
      return;
    }
    await this.applyAccessHeader(request, response);
    if (error.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    response.status(ERROR_STATUS[error.code]).json({
      error: {
        code: error.code,
        requestId,
        ...(error.fields && { fields: error.fields }),
        ...(error.preview && { preview: error.preview }),
      },
    });
  }

  private async applyAccessHeader(request: Request, response: Response): Promise<void> {
    try {
      // Unknown paths and unreadable bodies fail before the guard has authenticated anyone.
      if (!request.auth && request.headers.authorization) {
        request.auth = (await this.sessions.authenticate(request)) ?? undefined;
      }
      await this.accessHeader.apply(request, response);
    } catch (error) {
      // A rejected token has no memberships to report; anything else must not hide the error.
      if (!(error instanceof ApiError)) this.logger.error(describeError(error));
    }
  }
}
