import { Injectable } from '@nestjs/common';
import { type Role } from '@kp/shared';
import { type AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { allowLongStatements, PrismaService, type Db, type Tx } from '../prisma/prisma.service.js';

const VIEW_WINDOW_MS = 15 * 60_000;
const PURGE_LIMITS = { statementMs: 300_000, lockMs: 30_000 };

export interface AuditEntry {
  familyId: string;
  childId?: string | null;
  /** Null for anonymous openings and system jobs. */
  actorUserId?: string | null;
  actorRole?: Role | null;
  action: AuditAction;
  target?: string;
  targetId?: string | null;
  /** Ids and enum values only. */
  metadata?: Record<string, string>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** For changes: pass the transaction of the action, so that neither happens without the other. */
  async record(entry: AuditEntry, db: Db = this.prisma): Promise<void> {
    await db.auditLog.create({ data: checked(entry) });
  }

  /** One row per person, child and section in a 15-minute window. */
  async recordView(entry: Omit<AuditEntry, 'action'> & { target: string }): Promise<void> {
    const window = Math.floor(Date.now() / VIEW_WINDOW_MS);
    const { familyId, childId, actorUserId, target } = entry;
    const dedupeKey = [familyId, actorUserId ?? '-', childId ?? '-', target, window].join('|');
    await this.prisma.auditLog.createMany({
      data: [{ ...checked({ ...entry, action: 'SECTION_VIEWED' }), dedupeKey }],
      skipDuplicates: true,
    });
  }

  async purgeExpired(): Promise<void> {
    await this.purge((tx) => tx.$queryRaw`SELECT audit_purge_expired()::text`);
  }

  /** The database refuses unless the family is in PURGING. */
  async purgeFamily(familyId: string): Promise<void> {
    await this.purge((tx) => tx.$queryRaw`SELECT audit_purge_family(${familyId}::uuid)::text`);
  }

  /** A purge deletes many rows at once, so it gets more time than a request. */
  private async purge(run: (tx: Tx) => Promise<unknown>): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, PURGE_LIMITS);
        await run(tx);
      },
      { timeout: PURGE_LIMITS.statementMs },
    );
  }
}

function checked(entry: AuditEntry): Prisma.AuditLogCreateInput {
  for (const value of Object.values(entry.metadata ?? {})) {
    // No spaces, dots or "@": free text and addresses cannot get in by accident.
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new Error('audit metadata: ids and enums only');
  }
  return entry;
}
