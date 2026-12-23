import { SetMetadata } from '@nestjs/common';

export const JOB_HANDLER = 'kp:job-handler';

export type Period = 'quarterHour' | 'hour' | 'day';

export interface JobContext {
  id: string;
  attempt: number;
  /** Aborted when the lease was lost: another runner may be working on the job. */
  signal: AbortSignal;
}

export interface JobHandlerOptions {
  kind: string;
  /** Periodic jobs are created by the runner, one per period. */
  every?: Period;
}

/**
 * Marks a provider method as `(payload, context) => Promise<void>`. Delivery is at least once:
 * the method must be idempotent and re-check the database.
 */
export const JobHandler = (kind: string, options: { every?: Period } = {}) =>
  SetMetadata(JOB_HANDLER, { kind, ...options } satisfies JobHandlerOptions);
