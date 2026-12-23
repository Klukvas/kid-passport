import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { emptySchema, noticeListSchema, noticeParamsSchema } from '@kp/shared';
import { type z } from 'zod';
import { Authenticated } from '../../core/authz/declarations.js';
import { ApiError } from '../../core/http/errors.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';

const PAGE = 100;

@Controller('me/notices')
export class NoticesController {
  constructor(private readonly prisma: PrismaService) {}

  @Authenticated()
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    const notices = await this.prisma.notice.findMany({
      where: {
        userId: auth.userId,
        // A family that is being purged is gone for every purpose.
        OR: [{ familyId: null }, { family: { status: { not: 'PURGING' } } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE,
    });
    return serialize(noticeListSchema, {
      notices: notices.map((notice) => ({
        id: notice.id,
        kind: notice.kind,
        familyId: notice.familyId,
        params: notice.params as Record<string, string> | null,
        readAt: notice.readAt?.toISOString() ?? null,
        createdAt: notice.createdAt.toISOString(),
      })),
    });
  }

  @Authenticated({ plan: 'ANY' })
  @Post(':noticeId/read')
  @HttpCode(200)
  async read(
    @CurrentAuth() auth: AuthContext,
    @Param(zod(noticeParamsSchema)) { noticeId }: z.output<typeof noticeParamsSchema>,
  ) {
    const own = { id: noticeId, userId: auth.userId };
    if ((await this.prisma.notice.count({ where: own })) === 0) throw new ApiError('NOT_FOUND');
    await this.prisma.notice.updateMany({
      where: { ...own, readAt: null },
      data: { readAt: new Date() },
    });
    return serialize(emptySchema, {});
  }
}
