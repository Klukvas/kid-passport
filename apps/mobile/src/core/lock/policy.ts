export const LOCK_AFTER_MS = 60 * 1000;

export function shouldLock(enabled: boolean, hiddenAt: number | null, now: number): boolean {
  return enabled && hiddenAt !== null && now - hiddenAt >= LOCK_AFTER_MS;
}
