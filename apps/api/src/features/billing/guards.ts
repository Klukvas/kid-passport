import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { type Request } from 'express';
import { ApiError } from '../../core/http/errors.js';

/**
 * Runs after the global guard. The apps may neither manage a web subscription nor see its
 * address or price, so their sessions are refused.
 */
@Injectable()
export class WebSessionOnly implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.switchToHttp().getRequest<Request>().auth?.kind !== 'WEB') {
      throw new ApiError('FORBIDDEN');
    }
    return true;
  }
}

/** For the public price list: a request with an app's bearer token is refused. */
@Injectable()
export class SiteOnly implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.switchToHttp().getRequest<Request>().headers.authorization) {
      throw new ApiError('FORBIDDEN');
    }
    return true;
  }
}
