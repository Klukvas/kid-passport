import { ApiError } from '../http/errors.js';

export interface SlotLimits {
  /** At once for one key, e.g. a user. */
  perKey: number;
  /** At once in this process. */
  total: number;
  /** After this long in line the answer is "busy, try again". */
  waitMs: number;
}

const MAX_WAITING = 200;
const RETRY_SECONDS = 5;

/** Bounds heavy work in this process; what does not fit waits for its turn. */
export class Slots {
  private readonly running = new Map<string, number>();
  private readonly waiting = new Set<{ key: string; start: () => void }>();
  private total = 0;

  constructor(private readonly limits: SlotLimits) {}

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (this.fits(key)) this.take(key);
    else await this.turn(key);
    try {
      return await work();
    } finally {
      this.release(key);
    }
  }

  private turn(key: string): Promise<void> {
    const busy = () => new ApiError('UNAVAILABLE', { retryAfterSeconds: RETRY_SECONDS });
    if (this.waiting.size >= MAX_WAITING) return Promise.reject(busy());
    return new Promise((resolve, reject) => {
      const entry = {
        key,
        start: () => {
          clearTimeout(timer);
          this.waiting.delete(entry);
          this.take(key);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        this.waiting.delete(entry);
        reject(busy());
      }, this.limits.waitMs);
      this.waiting.add(entry);
    });
  }

  private fits(key: string): boolean {
    return this.total < this.limits.total && (this.running.get(key) ?? 0) < this.limits.perKey;
  }

  private take(key: string): void {
    this.total += 1;
    this.running.set(key, (this.running.get(key) ?? 0) + 1);
  }

  private release(key: string): void {
    this.total -= 1;
    const left = this.running.get(key)! - 1;
    if (left > 0) this.running.set(key, left);
    else this.running.delete(key);
    // In order of arrival; one who has to wait for a slot of their own does not hold up others.
    for (const entry of this.waiting) if (this.fits(entry.key)) entry.start();
  }
}
