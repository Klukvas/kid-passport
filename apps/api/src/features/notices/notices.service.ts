import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService, type Db } from '../../core/prisma/prisma.service.js';

export interface NewNotice {
  userId: string;
  familyId?: string;
  /** The client takes the text from its dictionary by this key. */
  kind: string;
  /** Ids, enum values and dates only. */
  params?: Record<string, string>;
  /** "<entity>:<id>:<step>:<userId>": a repeated call cannot create a second notice. */
  dedupeKey: string;
}

@Injectable()
export class NoticesService {
  constructor(private readonly prisma: PrismaService) {}

  /** False when the notice already existed. */
  async create(notice: NewNotice, db: Db = this.prisma): Promise<boolean> {
    const { count } = await db.notice.createMany({
      data: [{ id: randomUUID(), ...notice }],
      skipDuplicates: true,
    });
    return count === 1;
  }
}
