import { Injectable } from '@nestjs/common';
import { ACCESS_HEADER, formatAccessHeader } from '@kp/shared';
import { type Request, type Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class AccessHeader {
  constructor(private readonly prisma: PrismaService) {}

  /** Lists the memberships valid right now, on every response of a mobile session. */
  async apply(request: Request, response: Response): Promise<void> {
    if (request.auth?.kind !== 'MOBILE' || response.headersSent) return;
    const memberships = await this.prisma.membership.findMany({
      where: {
        userId: request.auth.userId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        family: { status: { not: 'PURGING' } },
      },
      select: { familyId: true, version: true, role: true },
      orderBy: { familyId: 'asc' },
    });
    // "none" is explicit: an absent or empty header must never make a client wipe its cache.
    const value = memberships.length > 0 ? formatAccessHeader(memberships) : 'none';
    response.setHeader(ACCESS_HEADER, value);
  }
}
