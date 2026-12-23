import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { ENV, type Env } from '../config/env.js';

export type Tx = Prisma.TransactionClient;
/** Accepted by services that may run inside a caller's transaction. */
export type Db = PrismaService | Tx;

interface PoolSettings {
  /** `application_name`: tells the pools apart in pg_stat_activity. */
  name: string;
  max: number;
  /** How long a caller waits for a free connection. */
  acquireMs: number;
  lockMs: number;
  statementMs: number;
}

// Raw queries pass instants as parameters; a non-UTC session zone would shift them.
// The database cancels what waits or runs too long, so a lock never keeps a connection for ever.
const adapterFor = (connectionString: string, pool: PoolSettings) =>
  new PrismaPg({
    connectionString,
    max: pool.max,
    connectionTimeoutMillis: pool.acquireMs,
    application_name: pool.name,
    options: `-c timezone=UTC -c lock_timeout=${pool.lockMs} -c statement_timeout=${pool.statementMs}`,
  });

/**
 * The pool of the application. One API process holds at most DB_POOL_MAX connections here and
 * DB_PUBLIC_POOL_MAX in `PublicPagePrisma` (10 + 4 by default).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({
      adapter: adapterFor(env.DATABASE_URL, {
        name: 'kp-api',
        max: env.DB_POOL_MAX,
        acquireMs: env.DB_POOL_ACQUIRE_TIMEOUT_MS,
        lockMs: env.DB_LOCK_TIMEOUT_MS,
        statementMs: env.DB_STATEMENT_TIMEOUT_MS,
      }),
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}

/** A small pool of its own for the emergency page: whatever holds up the API leaves it free. */
@Injectable()
export class PublicPagePrisma extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({
      adapter: adapterFor(env.DATABASE_URL, {
        name: 'kp-emergency',
        max: env.DB_PUBLIC_POOL_MAX,
        acquireMs: env.DB_PUBLIC_ACQUIRE_TIMEOUT_MS,
        lockMs: env.DB_PUBLIC_TIMEOUT_MS,
        statementMs: env.DB_PUBLIC_TIMEOUT_MS,
      }),
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}

/**
 * Longer limits for one transaction whose work is legitimately long: erasure, purge. The
 * transaction needs a matching `timeout` of its own.
 */
export async function allowLongStatements(
  tx: Tx,
  { statementMs, lockMs }: { statementMs: number; lockMs: number },
): Promise<void> {
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${Math.trunc(statementMs)}`);
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${Math.trunc(lockMs)}`);
}

/** No free connection for a transaction, or one that ran out of its time. */
const BUSY_PRISMA = new Set(['P2024', 'P2028']);
/** Lock timeout and statement timeout. */
const BUSY_POSTGRES = new Set(['55P03', '57014']);
/** The driver reports a full pool with this text and nothing else. */
const POOL_FULL = 'timeout exceeded when trying to connect';

/**
 * True when the database did not get to the work in time; the same request may work later. Codes
 * are compared, never searched for in a message: messages quote paths and data.
 */
export function isDatabaseBusy(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const meta = error.meta as
      { driverAdapterError?: { cause?: { originalCode?: string } } } | undefined;
    return (
      BUSY_PRISMA.has(error.code) ||
      BUSY_POSTGRES.has(meta?.driverAdapterError?.cause?.originalCode ?? '')
    );
  }
  return error instanceof Error && error.message === POOL_FULL;
}
