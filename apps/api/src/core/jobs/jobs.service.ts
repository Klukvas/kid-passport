import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService, type Db } from '../prisma/prisma.service.js';

export interface NewJob {
  kind: string;
  /** A second job with the same key is not created. */
  dedupeKey: string;
  /** Ids and dates only. */
  payload?: Record<string, string>;
  runAt?: Date;
}

@Injectable()
export class JobsService {
  constructor(private readonly prisma: PrismaService) {}

  async enqueue(job: NewJob, db: Db = this.prisma): Promise<void> {
    await db.job.createMany({
      data: [{ id: randomUUID(), payload: {}, runAt: new Date(), ...job }],
      skipDuplicates: true,
    });
  }

  /** A row of work that is already done: what a later step has to know happened, and when. */
  async recordDone(job: Omit<NewJob, 'runAt'>, db: Db = this.prisma): Promise<void> {
    const now = new Date();
    await db.job.createMany({
      data: [
        { id: randomUUID(), payload: {}, ...job, status: 'DONE', runAt: now, finishedAt: now },
      ],
      skipDuplicates: true,
    });
  }

  /** Removes a job that has not finished, e.g. to plan it again for another moment. */
  async cancel(dedupeKey: string, db: Db = this.prisma): Promise<void> {
    await db.job.deleteMany({ where: { dedupeKey, status: 'READY' } });
  }
}
