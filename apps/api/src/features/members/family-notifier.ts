import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { MAIL, type MailProvider } from '../../core/mail/mail.js';
import { PrismaService, type Db, type Tx } from '../../core/prisma/prisma.service.js';
import { NoticesService } from '../notices/notices.service.js';
import { familyMail, formatMailDate, type FamilyMailKind } from './mail/family-mail.js';

export interface FamilyEvent {
  familyId: string;
  userIds: string[];
  /** The notice kind; the client has the text. */
  kind: string;
  /** Ids, enum values and dates only. */
  params?: Record<string, string>;
  /** Unique per event: a repeat creates neither a notice nor a letter. */
  key: string;
  mail?: FamilyMailKind;
  /** The date a letter mentions: a moment, or a calendar date as `YYYY-MM-DD`. */
  date?: Date | string;
}

@Injectable()
export class FamilyNotifier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notices: NoticesService,
    private readonly jobs: JobsService,
    @Inject(MAIL) private readonly mail: MailProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async tell(tx: Tx, { familyId, userIds, kind, params, key, mail, date }: FamilyEvent) {
    for (const userId of new Set(userIds)) {
      const dedupeKey = `${key}:${userId}`;
      const created = await this.notices.create({ userId, familyId, kind, params, dedupeKey }, tx);
      if (!created || !mail) continue;
      await this.jobs.enqueue(
        {
          kind: 'mail.family',
          dedupeKey: `mail:${dedupeKey}`,
          payload: {
            userId,
            mail,
            ...(date && { date: typeof date === 'string' ? date : date.toISOString() }),
          },
        },
        tx,
      );
    }
  }

  /** User ids of the active parents. */
  async parents(db: Db, familyId: string, except?: string): Promise<string[]> {
    const rows = await db.membership.findMany({
      where: { familyId, role: 'PARENT', status: 'ACTIVE' },
      select: { userId: true },
    });
    return rows.map((row) => row.userId).filter((userId) => userId !== except);
  }

  @JobHandler('mail.family')
  async send(payload: unknown): Promise<void> {
    const { userId, mail, date } = payload as {
      userId: string;
      mail: FamilyMailKind;
      date?: string;
    };
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.purgingAt) return;
    // A calendar date is the same everywhere; a moment is told in the reader's zone.
    const zone = date?.length === 10 ? 'UTC' : user.timezone;
    const when = date
      ? formatMailDate(new Date(date), user.locale, zone, mail === 'parentEndedRecords')
      : '';
    await this.mail.send(familyMail(user.email, user.locale, mail, when, this.env.BRAND_NAME));
  }
}
