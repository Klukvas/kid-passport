import { Injectable } from '@nestjs/common';
import { type Request } from 'express';
import { ApiError } from '../http/errors.js';
import { type AuthContext } from '../http/request.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SESSION_COOKIE } from './cookie.js';
import { hashToken } from './tokens.js';

const LAST_SEEN_STEP_MS = 5 * 60_000;

@Injectable()
export class SessionAuth {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Null without credentials; throws for credentials that do not work. A request with an
   * Authorization header never reads cookies.
   */
  async authenticate(request: Request): Promise<AuthContext | null> {
    const authorization = request.headers.authorization;
    if (authorization !== undefined) {
      const token = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization)?.[1];
      if (!token) throw new ApiError('UNAUTHENTICATED');
      return this.session(token, 'MOBILE');
    }
    const cookie = (request.cookies as Record<string, unknown> | undefined)?.[SESSION_COOKIE];
    return typeof cookie === 'string' && cookie ? this.session(cookie, 'WEB') : null;
  }

  private async session(token: string, kind: AuthContext['kind']): Promise<AuthContext> {
    const now = new Date();
    const session = await this.prisma.session.findUnique({
      where: { accessHash: hashToken(token) },
      include: {
        user: { select: { purgingAt: true } },
        refreshTokens: {
          where: { confirmedAt: null, supersededAt: null },
          select: { id: true },
        },
      },
    });
    if (!session || session.kind !== kind) throw new ApiError('UNAUTHENTICATED');
    if (session.revokedAt || session.expiresAt <= now || session.user.purgingAt) {
      throw new ApiError('SESSION_REVOKED');
    }
    if (session.accessExpiresAt <= now) {
      // A web session has nothing to refresh with.
      throw new ApiError(kind === 'MOBILE' ? 'ACCESS_TOKEN_EXPIRED' : 'UNAUTHENTICATED');
    }
    // First use of this access token confirms the refresh token issued with it.
    if (session.refreshTokens.length > 0) {
      await this.prisma.refreshToken.updateMany({
        where: { sessionId: session.id, confirmedAt: null, supersededAt: null },
        data: { confirmedAt: now },
      });
    }
    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_STEP_MS) {
      await this.prisma.session.updateMany({
        where: { id: session.id },
        data: { lastSeenAt: now },
      });
    }
    return { userId: session.userId, sessionId: session.id, kind };
  }
}
