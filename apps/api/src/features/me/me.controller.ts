import { Body, Controller, Delete, Get, Param, Patch, Put } from '@nestjs/common';
import {
  emptySchema,
  meAccessSchema,
  meEntitlementsSchema,
  putDeviceSchema,
  sessionListSchema,
  sessionParamsSchema,
  updateMeSchema,
  userSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { Authenticated } from '../../core/authz/declarations.js';
import { ApiError } from '../../core/http/errors.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { SessionService } from '../auth/session.service.js';
import { MeService } from './me.service.js';
import { toUser } from './user-view.js';

@Controller('me')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
  ) {}

  @Authenticated()
  @Get()
  async read(@CurrentAuth() auth: AuthContext) {
    return serialize(userSchema, toUser(await this.me.find(auth.userId)));
  }

  @Authenticated({ plan: 'ANY' })
  @Patch()
  async update(
    @CurrentAuth() auth: AuthContext,
    @Body(zod(updateMeSchema)) body: z.output<typeof updateMeSchema>,
  ) {
    return serialize(userSchema, toUser(await this.me.update(auth.userId, body)));
  }

  @Authenticated()
  @Get('sessions')
  async listSessions(@CurrentAuth() auth: AuthContext) {
    const sessions = await this.prisma.session.findMany({
      where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    });
    return serialize(sessionListSchema, {
      sessions: sessions.map((session) => ({
        id: session.id,
        kind: session.kind,
        deviceLabel: session.deviceLabel,
        createdAt: session.createdAt.toISOString(),
        lastSeenAt: session.lastSeenAt.toISOString(),
        current: session.id === auth.sessionId,
      })),
    });
  }

  /** Signs out every other device. */
  @Authenticated({ plan: 'ANY' })
  @Delete('sessions')
  async revokeOthers(@CurrentAuth() auth: AuthContext) {
    await this.sessions.revoke({ userId: auth.userId, id: { not: auth.sessionId } }, 'user');
    return serialize(emptySchema, {});
  }

  @Authenticated({ plan: 'ANY' })
  @Delete('sessions/:sessionId')
  async revoke(
    @CurrentAuth() auth: AuthContext,
    @Param(zod(sessionParamsSchema)) { sessionId }: z.output<typeof sessionParamsSchema>,
  ) {
    const ended = await this.sessions.revoke({ id: sessionId, userId: auth.userId }, 'user');
    if (ended === 0) throw new ApiError('NOT_FOUND');
    return serialize(emptySchema, {});
  }

  @Authenticated()
  @Get('access')
  async access(@CurrentAuth() auth: AuthContext) {
    return serialize(meAccessSchema, { families: await this.me.access(auth.userId) });
  }

  @Authenticated()
  @Get('entitlements')
  async entitlements(@CurrentAuth() auth: AuthContext) {
    return serialize(meEntitlementsSchema, { families: await this.me.entitlements(auth.userId) });
  }

  @Authenticated({ plan: 'ANY' })
  @Put('devices/current')
  async putDevice(
    @CurrentAuth() auth: AuthContext,
    @Body(zod(putDeviceSchema)) body: z.output<typeof putDeviceSchema>,
  ) {
    await this.me.putDevice(auth.userId, auth.sessionId, body);
    return serialize(emptySchema, {});
  }
}
