import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type TokenPair } from '@kp/shared';
import {
  ACCESS_TTL_MS,
  REFRESH_TTL_MS,
  SESSION_MAX_MS,
  WEB_SESSION_MS,
  hashToken,
  newToken,
} from '../../core/auth/tokens.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type Prisma, type SessionKind } from '../../generated/prisma/client.js';

export interface IssuedSession {
  sessionId: string;
  kind: SessionKind;
  /** The bearer token of a mobile session or the cookie value of a web one. */
  accessToken: string;
  accessExpiresAt: Date;
  expiresAt: Date;
  /** Mobile only. */
  refreshToken?: string;
}

export interface Refreshed {
  userId: string;
  sessionId: string;
  tokens: TokenPair;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    tx: Tx,
    userId: string,
    kind: SessionKind,
    deviceLabel: string | undefined,
  ): Promise<IssuedSession> {
    const now = new Date();
    const id = randomUUID();
    const accessToken = newToken();
    const mobile = kind === 'MOBILE';
    const expiresAt = new Date(now.getTime() + (mobile ? SESSION_MAX_MS : WEB_SESSION_MS));
    const accessExpiresAt = mobile ? new Date(now.getTime() + ACCESS_TTL_MS) : expiresAt;
    await tx.session.create({
      data: {
        id,
        userId,
        kind,
        accessHash: hashToken(accessToken),
        accessExpiresAt,
        expiresAt,
        deviceLabel: deviceLabel || null,
        createdAt: now,
        lastSeenAt: now,
      },
    });
    const refreshToken = mobile ? await this.issueRefresh(tx, id, null, now) : undefined;
    return { sessionId: id, kind, accessToken, accessExpiresAt, expiresAt, refreshToken };
  }

  /**
   * Rotation. An old token may be presented again for as long as its successor is unconfirmed
   * (the response was lost); afterwards, and for a superseded token, reuse revokes the session.
   */
  async refresh(presented: string): Promise<Refreshed> {
    const tokenHash = hashToken(presented);
    const found = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { sessionId: true },
    });
    if (!found) throw new ApiError('SESSION_REVOKED');
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${found.sessionId}::uuid FOR UPDATE`;
      const now = new Date();
      const session = await tx.session.findUnique({
        where: { id: found.sessionId },
        include: { user: { select: { purgingAt: true } } },
      });
      const token = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { successors: { where: { supersededAt: null } } },
      });
      if (!session || !token || session.kind !== 'MOBILE') return null;
      if (session.revokedAt || session.expiresAt <= now || session.user.purgingAt) return null;
      if (token.createdAt.getTime() + REFRESH_TTL_MS <= now.getTime()) return null;
      const successor = token.successors[0];
      if (token.supersededAt || successor?.confirmedAt) {
        await this.revoke({ id: session.id }, 'refresh_reuse', tx);
        return null;
      }
      if (successor) {
        await tx.refreshToken.update({ where: { id: successor.id }, data: { supersededAt: now } });
      }
      await tx.refreshToken.update({
        where: { id: token.id },
        data: { usedAt: token.usedAt ?? now, confirmedAt: token.confirmedAt ?? now },
      });
      const accessToken = newToken();
      const accessExpiresAt = new Date(
        Math.min(now.getTime() + ACCESS_TTL_MS, session.expiresAt.getTime()),
      );
      await tx.session.update({
        where: { id: session.id },
        data: { accessHash: hashToken(accessToken), accessExpiresAt, lastSeenAt: now },
      });
      const refreshToken = await this.issueRefresh(tx, session.id, token.id, now);
      return {
        userId: session.userId,
        sessionId: session.id,
        tokens: {
          accessToken,
          accessExpiresAt: accessExpiresAt.toISOString(),
          refreshToken,
        },
      };
    });
    // Thrown after the commit, so that a revocation stays.
    if (!result) throw new ApiError('SESSION_REVOKED');
    return result;
  }

  /** Ends the matching sessions and stops pushes to their devices. Returns how many ended. */
  async revoke(
    where: Prisma.SessionWhereInput,
    reason: 'logout' | 'user' | 'refresh_reuse',
    tx?: Tx,
  ): Promise<number> {
    // A revoked session never keeps its device: both or neither.
    if (!tx) return this.prisma.$transaction((own) => this.revoke(where, reason, own));
    const sessions = await tx.session.findMany({
      where: { ...where, revokedAt: null },
      select: { id: true },
    });
    const ids = sessions.map((session) => session.id);
    await tx.session.updateMany({
      where: { id: { in: ids }, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    await tx.device.deleteMany({ where: { sessionId: { in: ids } } });
    return ids.length;
  }

  private async issueRefresh(
    tx: Tx,
    sessionId: string,
    parentId: string | null,
    now: Date,
  ): Promise<string> {
    const token = newToken();
    await tx.refreshToken.create({
      data: {
        id: randomUUID(),
        sessionId,
        parentId,
        tokenHash: hashToken(token),
        createdAt: now,
      },
    });
    return token;
  }
}
