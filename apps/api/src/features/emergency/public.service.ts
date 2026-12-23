import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { publicEmergencyCardSchema, publicEmergencyParamsSchema } from '@kp/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { hashToken } from '../../core/auth/tokens.js';
import { AppHmac } from '../../core/crypto/app-hmac.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PublicPagePrisma, type PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { addressSubject } from '../../core/rate-limit/address-subject.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import {
  bloodGroupOf,
  firstNameOf,
  loadAllergies,
  loadContacts,
  loadMedications,
} from './card-data.js';
import { Gate } from './gate.js';

/** How long the card waits for a limiter, a counter or the log before it is served anyway. */
const ACCOUNTING_MS = 1500;
/** How long accounting may wait for its turn; after the first part of that without the reader. */
const QUEUE_MS = 30_000;
/** How long a shutdown waits for the openings still in line. */
const DRAIN_MS = 5000;
/**
 * One connection of the page's own pool for each part of the accounting, so that at least one is
 * left for reading the card while all three hang.
 */
const CONNECTIONS_PER_PART = 1;
type Part = 'limit' | 'counter' | 'audit';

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
export class PublicService implements OnApplicationShutdown {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(
    private readonly db: PublicPagePrisma,
    private readonly crypto: FamilyCryptoService,
    private readonly hmac: AppHmac,
    private readonly audit: AuditService,
  ) {}

  private readonly gates: Record<Part, Gate> = {
    limit: new Gate(CONNECTIONS_PER_PART),
    counter: new Gate(CONNECTIONS_PER_PART),
    audit: new Gate(CONNECTIONS_PER_PART),
  };

  /**
   * Seconds to wait for an address that keeps trying unknown tokens; null lets it pass. A working
   * link is never refused, so this is asked only after the lookup has missed.
   */
  async refuseUnknown(address: string): Promise<number | null> {
    const state = await this.hit('unknown', address);
    return state && !state.allowed ? state.retryAfterSeconds : null;
  }

  /** Null for unknown, revoked and expired links and for children or families being deleted. */
  async find(token: string): Promise<FoundLink | null> {
    if (!publicEmergencyParamsSchema.safeParse({ token }).success) return null;
    return this.db.emergencyLink.findFirst({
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
    const child = await this.db.child.findFirstOrThrow({
      where: { id: childId, familyId },
      select: { id: true, firstNameEnc: true, bloodGroupEnc: true },
    });
    const cipher = await this.crypto.forFamily(familyId, this.db, true);
    const scope = { familyId, childId };
    const card = publicEmergencyCardSchema.parse({
      firstName: firstNameOf(cipher, child),
      allergies: (await loadAllergies(this.db, cipher, scope)).items,
      medications: (await loadMedications(this.db, cipher, scope)).items,
      bloodGroup: bloodGroupOf(cipher, child),
      contacts: (await loadContacts(this.db, cipher, scope)).items,
      expiresAt: expiresAt.toISOString(),
    });
    const creator = createdById
      ? await this.db.user.findUnique({
          where: { id: createdById },
          select: { timezone: true },
        })
      : null;
    return { card, timeZone: creator?.timezone ?? 'Europe/Kyiv' };
  }

  /**
   * Counter, log and the rate of one address are independent: one that fails does not stop the
   * others. Many openings from one address only raise a signal.
   */
  async recordOpening({ id, familyId, childId }: FoundLink, address: string): Promise<void> {
    const rate = async () => {
      const state = await this.hit('requests', address);
      if (state && !state.allowed) captureSignal('emergency_rate_exceeded');
    };
    await Promise.all([
      rate(),
      this.bestEffort('counter', (tx) =>
        tx.emergencyLink.updateMany({
          where: { id },
          data: { openCount: { increment: 1 }, lastOpenedAt: new Date() },
        }),
      ),
      this.bestEffort('audit', (tx) =>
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
    ]);
  }

  private hit(limit: keyof typeof LIMITS, address: string) {
    return this.bestEffort('limit', (tx) =>
      // The limiter on the connection of this transaction, so that its timeout applies.
      new RateLimiter(tx as PrismaService, this.hmac).hit({
        ...LIMITS[limit],
        subject: addressSubject(address),
      }),
    );
  }

  /**
   * The card matters more than the accounting (plan 2.9): the reader waits for it only briefly, and
   * a failure only raises a signal. In a rush of openings the rest is recorded after the answer. A
   * statement that hangs is cancelled by the database, and each part holds one connection at a
   * time, so an outage of the accounting leaves connections for reading cards.
   */
  private async bestEffort<T>(part: Part, run: (tx: Tx) => Promise<T>): Promise<T | null> {
    const work = this.inTurn(part, run).catch(() => {
      captureSignal('emergency_accounting_failed', { part });
      return null;
    });
    this.pending.add(work);
    void work.then(() => this.pending.delete(work));
    let timer: NodeJS.Timeout | undefined;
    const patience = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ACCOUNTING_MS);
    });
    try {
      return await Promise.race([work, patience]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The server takes no requests any more: the line is emptied, then the connections close. */
  async onApplicationShutdown(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise((resolve) => {
      timer = setTimeout(resolve, DRAIN_MS);
    });
    await Promise.race([Promise.all(this.pending), deadline]);
    clearTimeout(timer);
    if (this.pending.size > 0) {
      captureSignal('emergency_accounting_lost', { count: String(this.pending.size) });
    }
    await this.db.$disconnect();
  }

  private async inTurn<T>(part: Part, run: (tx: Tx) => Promise<T>): Promise<T> {
    const leave = await this.gates[part].enter(QUEUE_MS);
    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${ACCOUNTING_MS}`);
        return run(tx);
      });
    } finally {
      leave();
    }
  }
}
