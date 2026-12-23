import { Inject, Injectable } from '@nestjs/common';
import { type Request } from 'express';
import { ENV, type Env } from '../config/env.js';
import { AppHmac, safeEqual } from '../crypto/app-hmac.js';
import { ApiError } from '../http/errors.js';

export const CSRF_HEADER = 'x-csrf-token';

@Injectable()
export class Csrf {
  private readonly origin: string;

  constructor(
    private readonly hmac: AppHmac,
    @Inject(ENV) env: Env,
  ) {
    this.origin = new URL(env.PUBLIC_WEB_URL ?? 'http://localhost:3000').origin;
  }

  tokenFor(sessionId: string): string {
    return Buffer.from(this.hmac.mac('csrf', sessionId)).toString('base64url');
  }

  /** Also for sign-in through the website, where there is no session yet. */
  assertOrigin(request: Request): void {
    if (request.headers.origin !== this.origin) throw new ApiError('FORBIDDEN');
  }

  assertRequest(request: Request, sessionId: string): void {
    this.assertOrigin(request);
    const token = request.headers[CSRF_HEADER];
    if (typeof token !== 'string' || !safeEqual(token, this.tokenFor(sessionId))) {
      throw new ApiError('FORBIDDEN');
    }
  }
}
