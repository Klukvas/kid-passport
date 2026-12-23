import { SetMetadata } from '@nestjs/common';

export const JOB_HANDLER = 'kp:job-handler';

export type Period = 'quarterHour' | 'hour' | 'day';

export interface JobContext {
  id: string;
  attempt: number;
  /**
   * Aborted when the lease was lost, the time limit passed or the server is stopping: the job
   * may be run again, so stop working on it.
   */
  signal: AbortSignal;
}

export interface JobHandlerOptions {
  kind: string;
  /** Periodic jobs are created by the runner, one per period. */
  every?: Period;
  /** A run that takes longer fails and is retried; defaults to MAX_RUN_MS of the runner. */
  maxMs?: number;
}

/**
 * Marks a provider method as `(payload, context) => Promise<void>`. Delivery is at least once:
 * the method must be idempotent and re-check the database.
 */
export const JobHandler = (kind: string, options: Omit<JobHandlerOptions, 'kind'> = {}) =>
  SetMetadata(JOB_HANDLER, { kind, ...options } satisfies JobHandlerOptions);
