import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CONSENT_TEXT_VERSION,
  type Consent,
  type ConsentKind,
  type grantConsentSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { ENV, type Env } from '../../core/config/env.js';
import { ApiError } from '../../core/http/errors.js';
import { type MembershipContext } from '../../core/http/request.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { MAIL, type MailProvider } from '../../core/mail/mail.js';
import {
  allowLongStatements,
  PrismaService,
  type Db,
  type Tx,
} from '../../core/prisma/prisma.service.js';
import { ConsentEraser, type Condemned } from '../../core/registries/registries.js';
import { type Consent as ConsentRow } from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { FamilyNotifier } from '../members/family-notifier.js';
import { NoticesService } from '../notices/notices.service.js';
import { snapshotForFormerOwner } from '../ownership/protection.js';
import { consentWithdrawnMail } from './withdrawal-mail.js';

/** How long an erasure waits for the export snapshot of a removed parent. */
const SNAPSHOT_WAIT_MS = 24 * 3_600_000;
const SNAPSHOT_RETRY_MS = 5 * 60_000;
const ERASE_TIMEOUT_MS = 30_000;
/** An erasure waits out the writes of the family and deletes many rows. */
const ERASE_LIMITS = { statementMs: ERASE_TIMEOUT_MS, lockMs: 10_000 };

/** The owner erases everything of the kind in the family, a second parent their own rows. */
type WithdrawalScope = { all: true } | { consentUserId: string };
type Erasure = 'done' | 'scheduled';

const toConsent = (row: ConsentRow): Consent => ({
  userId: row.userId,
  kind: row.kind,
  textVersion: row.textVersion,
  locale: row.locale,
  grantedAt: row.grantedAt.toISOString(),
  withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
});

/**
 * Every write of health data or documents calls `assertGranted` in its transaction. Lock order:
 * the family row (only if the writer needs it, `PlanService.lockFamily`), then the consent.
 */
@Injectable()
export class ConsentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eraser: ConsentEraser,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly notices: NoticesService,
    private readonly notifier: FamilyNotifier,
    @Inject(MAIL) private readonly mail: MailProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Holds the consent until the end of the transaction, so a withdrawal waits for the write. */
  async assertGranted(tx: Tx, familyId: string, userId: string, kind: ConsentKind): Promise<void> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM consents
      WHERE "familyId" = ${familyId}::uuid AND "userId" = ${userId}::uuid
        AND kind = ${kind}::"ConsentKind" AND "withdrawnAt" IS NULL
      FOR SHARE`;
    if (rows.length === 0) throw new ApiError('CONSENT_REQUIRED');
  }

  async list(familyId: string): Promise<Consent[]> {
    const rows = await this.prisma.consent.findMany({
      where: { familyId },
      orderBy: [{ grantedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toConsent);
  }

  async grant(
    { familyId }: MembershipContext,
    userId: string,
    { kind, textVersion, locale }: z.output<typeof grantConsentSchema>,
  ): Promise<Consent> {
    if (textVersion !== CONSENT_TEXT_VERSION) {
      throw new ApiError('VALIDATION', { fields: [{ path: 'textVersion', code: 'invalid' }] });
    }
    return this.prisma.$transaction(async (tx) => {
      await lockForConsentChange(tx, familyId);
      const { role } = await currentMember(tx, familyId, userId, 'consents.manage');
      const active = await tx.consent.findFirst({
        where: { familyId, userId, kind, withdrawnAt: null },
      });
      if (active?.textVersion === textVersion) return toConsent(active);
      // A newer text replaces the old grant; no data is touched.
      if (active) {
        await tx.consent.update({ where: { id: active.id }, data: { withdrawnAt: new Date() } });
      }
      const created = await tx.consent.create({
        data: { id: randomUUID(), familyId, userId, kind, textVersion, locale },
      });
      await this.audit.record(
        {
          familyId,
          actorUserId: userId,
          actorRole: role,
          action: 'CONSENT_GRANTED',
          target: 'consent',
          targetId: created.id,
          metadata: { kind },
        },
        tx,
      );
      return toConsent(created);
    });
  }

  /** Without `confirm` only counts what a withdrawal would erase. */
  async withdraw(
    { familyId, isOwner }: MembershipContext,
    userId: string,
    kind: ConsentKind,
    confirm: boolean,
  ): Promise<{ withdrawn: boolean; erasure?: Erasure; counts: Record<string, number> }> {
    const own = { familyId, userId, kind, withdrawnAt: null };
    const scopeOf = (owner: boolean): WithdrawalScope =>
      owner ? { all: true } : { consentUserId: userId };
    if (!confirm) {
      if ((await this.prisma.consent.count({ where: own })) === 0) throw new ApiError('NOT_FOUND');
      const counts = await this.eraser.count(this.prisma, kind, {
        familyId,
        ...scopeOf(isOwner),
      });
      return { withdrawn: false, counts };
    }
    return this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, ERASE_LIMITS);
        await lockForConsentChange(tx, familyId);
        // The guard read the membership before the lock: ownership or the role may have changed.
        const membership = await currentMember(tx, familyId, userId, 'consents.manage');
        const whose = scopeOf(membership.isOwner);
        // Waits for writes that hold the consent; writes that come later find it withdrawn.
        await tx.$queryRaw`
          SELECT id FROM consents
          WHERE "familyId" = ${familyId}::uuid AND "userId" = ${userId}::uuid
            AND kind = ${kind}::"ConsentKind" AND "withdrawnAt" IS NULL
          FOR UPDATE`;
        const consent = await tx.consent.findFirst({ where: own });
        if (!consent) throw new ApiError('NOT_FOUND');
        const withdrawnAt = new Date();
        await tx.consent.update({ where: { id: consent.id }, data: { withdrawnAt } });
        const scope = { familyId, ...whose };
        if (membership.isOwner && kind !== 'DOCUMENT_PARSING') {
          const atStake = await this.eraser.count(tx, kind, scope);
          if (Object.values(atStake).some((count) => count > 0)) {
            const owner = { familyId, membershipId: membership.id };
            await snapshotForFormerOwner(tx, this.notifier, owner, consent.id);
          }
        }
        // Parsing consent has no rows of its own, so there is nothing to wait for.
        const erasure: Erasure =
          kind !== 'DOCUMENT_PARSING' && (await this.snapshotPending(familyId, tx))
            ? 'scheduled'
            : 'done';
        let counts: Record<string, number>;
        if (erasure === 'scheduled') {
          counts = await this.eraser.count(tx, kind, scope);
          const condemned = await this.eraser.ids(tx, kind, scope);
          await this.scheduleErasure(consent.id, JSON.stringify(condemned), tx);
        } else {
          counts = await this.eraser.erase(tx, kind, scope);
        }
        await this.audit.record(
          {
            familyId,
            actorUserId: userId,
            actorRole: membership.role,
            action: 'CONSENT_WITHDRAWN',
            target: 'consent',
            targetId: consent.id,
            metadata: { kind },
          },
          tx,
        );
        await this.tellOtherParents(tx, familyId, userId, consent.id, {
          consentKind: kind,
          erasure,
        });
        return { withdrawn: true, erasure, counts };
      },
      { timeout: ERASE_TIMEOUT_MS },
    );
  }

  @JobHandler('consents.erase')
  async eraseLater(payload: unknown): Promise<void> {
    const { consentId, ids } = payload as { consentId: string; ids: string };
    await this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, ERASE_LIMITS);
        const consent = await tx.consent.findUnique({ where: { id: consentId } });
        if (!consent?.withdrawnAt) return;
        const { familyId, kind, withdrawnAt } = consent;
        await lockForConsentChange(tx, familyId);
        const waiting = Date.now() < withdrawnAt.getTime() + SNAPSHOT_WAIT_MS;
        if (waiting && (await this.snapshotPending(familyId, tx))) {
          await this.scheduleErasure(consentId, ids, tx);
          return;
        }
        const when = { familyId, createdBefore: withdrawnAt };
        await this.eraser.eraseCondemned(tx, kind, when, JSON.parse(ids) as Condemned);
      },
      { timeout: ERASE_TIMEOUT_MS },
    );
  }

  @JobHandler('mail.consent-withdrawn')
  async sendWithdrawnMail(payload: unknown): Promise<void> {
    const { userId } = payload as { userId: string };
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.purgingAt) return;
    await this.mail.send(consentWithdrawnMail(user.email, user.locale, this.env.BRAND_NAME));
  }

  private async snapshotPending(familyId: string, db: Db): Promise<boolean> {
    const pending = await db.exportRequest.count({
      where: { familyId, reason: 'PARENT_REMOVED', status: 'QUEUED' },
    });
    return pending > 0;
  }

  private async scheduleErasure(consentId: string, ids: string, tx: Tx): Promise<void> {
    const runAt = new Date(Date.now() + SNAPSHOT_RETRY_MS);
    await this.jobs.enqueue(
      {
        kind: 'consents.erase',
        dedupeKey: `consent:${consentId}:erase:${runAt.getTime()}`,
        payload: { consentId, ids },
        runAt,
      },
      tx,
    );
  }

  private async tellOtherParents(
    tx: Tx,
    familyId: string,
    actorUserId: string,
    consentId: string,
    what: { consentKind: ConsentKind; erasure: Erasure },
  ): Promise<void> {
    const others = await tx.membership.findMany({
      where: { familyId, role: 'PARENT', status: 'ACTIVE', userId: { not: actorUserId } },
      select: { userId: true },
    });
    for (const { userId } of others) {
      const dedupeKey = `consent:${consentId}:withdrawn:${userId}`;
      await this.notices.create(
        {
          userId,
          familyId,
          kind: 'consent.withdrawn',
          params: { userId: actorUserId, ...what },
          dedupeKey,
        },
        tx,
      );
      await this.jobs.enqueue(
        { kind: 'mail.consent-withdrawn', dedupeKey, payload: { userId } },
        tx,
      );
    }
  }
}

/**
 * Serialises consent changes of a family. NO KEY UPDATE: a writer that holds its consent can
 * still insert rows that reference the family, so the two cannot deadlock.
 */
async function lockForConsentChange(tx: Tx, familyId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM families WHERE id = ${familyId}::uuid FOR NO KEY UPDATE`;
}
