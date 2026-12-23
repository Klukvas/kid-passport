import { Injectable } from '@nestjs/common';
import { publicEmergencyCardSchema, publicEmergencyParamsSchema } from '@kp/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { hashToken } from '../../core/auth/tokens.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { addressSubject } from '../../core/rate-limit/address-subject.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import {
  bloodGroupOf,
  firstNameOf,
  loadAllergies,
  loadContacts,
  loadMedications,
} from './card-data.js';

/** How long the card waits for a limiter, a counter or the log before it is served anyway. */
const ACCOUNTING_MS = 1500;

export const LIMITS = {
  requests: { action: 'emergency-ip', limit: 60, windowSeconds: 60 },
  unknown: { action: 'emergency-unknown-ip', limit: 10, windowSeconds: 600 },
} as const;

export interface FoundLink {
  id: string;
  familyId: string;
  childId: string;
  expiresAt: Date;
  createdById: string | null;
}

@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /** Seconds to wait when the address is over the limit; null lets the request pass. */
  async throttled(limit: keyof typeof LIMITS, address: string): Promise<number | null> {
    const state = await this.bestEffort('limit', () =>
      this.limiter.hit({ ...LIMITS[limit], subject: addressSubject(address) }),
    );
    return state && !state.allowed ? state.retryAfterSeconds : null;
  }

  /** Null for unknown, revoked and expired links and for children or families being deleted. */
  async find(token: string): Promise<FoundLink | null> {
    if (!publicEmergencyParamsSchema.safeParse({ token }).success) return null;
    return this.prisma.emergencyLink.findFirst({
      where: {
        tokenHash: hashToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        child: {
          status: { in: ['ACTIVE', 'ARCHIVED'] },
          family: { status: { not: 'PURGING' } },
        },
      },
      select: { id: true, familyId: true, childId: true, expiresAt: true, createdById: true },
    });
  }

  /** The card and the time zone to write its dates in: the one of whoever made the link. */
  async card({ familyId, childId, expiresAt, createdById }: FoundLink) {
    const child = await this.prisma.child.findFirstOrThrow({
      where: { id: childId, familyId },
      select: { id: true, firstNameEnc: true, bloodGroupEnc: true },
    });
    const cipher = await this.crypto.forFamily(familyId);
    const scope = { familyId, childId };
    const card = publicEmergencyCardSchema.parse({
      firstName: firstNameOf(cipher, child),
      allergies: (await loadAllergies(this.prisma, cipher, scope)).items,
      medications: (await loadMedications(this.prisma, cipher, scope)).items,
      bloodGroup: bloodGroupOf(cipher, child),
      contacts: (await loadContacts(this.prisma, cipher, scope)).items,
      expiresAt: expiresAt.toISOString(),
    });
    const creator = createdById
      ? await this.prisma.user.findUnique({
          where: { id: createdById },
          select: { timezone: true },
        })
      : null;
    return { card, timeZone: creator?.timezone ?? 'Europe/Kyiv' };
  }

  /** Counter and log are independent: one that fails does not stop the other. */
  async recordOpening({ id, familyId, childId }: FoundLink): Promise<void> {
    await Promise.all([
      this.bestEffort('counter', () =>
        this.bounded((tx) =>
          tx.emergencyLink.updateMany({
            where: { id },
            data: { openCount: { increment: 1 }, lastOpenedAt: new Date() },
          }),
        ),
      ),
      this.bestEffort('audit', () =>
        this.bounded((tx) =>
          this.audit.record(
            {
              familyId,
              childId,
              action: 'EMERGENCY_LINK_OPENED',
              target: 'emergencyLink',
              targetId: id,
            },
            tx,
          ),
        ),
      ),
    ]);
  }

  /** A statement that hangs is cancelled by the database, which frees the connection. */
  private bounded<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${ACCOUNTING_MS}`);
      return run(tx);
    });
  }

  /** The card matters more than the accounting (plan 2.9): a failure only raises a signal. */
  private async bestEffort<T>(part: string, run: () => Promise<T>): Promise<T | null> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), ACCOUNTING_MS);
        }),
      ]);
    } catch {
      captureSignal('emergency_accounting_failed', { part });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
