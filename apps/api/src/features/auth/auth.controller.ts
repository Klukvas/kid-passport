import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  csrfResponseSchema,
  emptySchema,
  mobileSessionResponseSchema,
  refreshResponseSchema,
  refreshSchema,
  requestCodeResponseSchema,
  requestCodeSchema,
  verifyCodeSchema,
  webSessionResponseSchema,
} from '@kp/shared';
import { type Request, type Response } from 'express';
import { type z } from 'zod';
import { clearSessionCookie, setSessionCookie } from '../../core/auth/cookie.js';
import { Csrf } from '../../core/auth/csrf.js';
import { Authenticated, Public } from '../../core/authz/declarations.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { toUser } from '../me/user-view.js';
import { LoginCodeService } from './login-code.service.js';
import { SessionService } from './session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly codes: LoginCodeService,
    private readonly sessions: SessionService,
    private readonly csrf: Csrf,
  ) {}

  @Public('sign-in starts without a session; the answer is the same for every e-mail')
  @Post('code')
  @HttpCode(202)
  async code(
    @Body(zod(requestCodeSchema)) body: z.output<typeof requestCodeSchema>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { challengeId, codeLength, deliver } = await this.codes.request(
      body.email,
      body.locale,
      request.ip ?? '',
    );
    // "close" also fires when the client gave up before reading the answer, but only once: a
    // client that left before this line would never get the letter.
    if (response.closed) deliver();
    else response.once('close', deliver);
    return serialize(requestCodeResponseSchema, { challengeId, codeLength });
  }

  @Public('proves ownership of the e-mail with a one-time code')
  @Post('verify')
  @HttpCode(200)
  async verify(
    @Body(zod(verifyCodeSchema)) body: z.output<typeof verifyCodeSchema>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (body.client === 'web') this.csrf.assertOrigin(request);
    const session = await this.codes.verify(body, request.ip ?? '');
    // The interceptor adds X-KP-Access for mobile sessions.
    request.auth = { userId: session.user.id, sessionId: session.sessionId, kind: session.kind };
    const user = toUser(session.user);
    if (session.kind === 'WEB') {
      setSessionCookie(response, session.accessToken, session.expiresAt);
      const csrfToken = this.csrf.tokenFor(session.sessionId);
      return serialize(webSessionResponseSchema, { csrfToken, user });
    }
    return serialize(mobileSessionResponseSchema, {
      accessToken: session.accessToken,
      accessExpiresAt: session.accessExpiresAt.toISOString(),
      refreshToken: session.refreshToken!,
      user,
    });
  }

  @Public('the refresh token in the body is the credential')
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body(zod(refreshSchema)) body: z.output<typeof refreshSchema>,
    @Req() request: Request,
  ) {
    const { userId, sessionId, tokens } = await this.sessions.refresh(body.refreshToken);
    request.auth = { userId, sessionId, kind: 'MOBILE' };
    return serialize(refreshResponseSchema, tokens);
  }

  @Authenticated({ plan: 'ANY' })
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) response: Response) {
    await this.sessions.revoke({ id: auth.sessionId }, 'logout');
    if (auth.kind === 'WEB') clearSessionCookie(response);
    return serialize(emptySchema, {});
  }

  @Authenticated()
  @Get('csrf')
  csrfToken(@CurrentAuth() auth: AuthContext) {
    return serialize(csrfResponseSchema, { csrfToken: this.csrf.tokenFor(auth.sessionId) });
  }
}
