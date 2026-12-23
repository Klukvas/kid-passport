export const LOCK_AFTER_MS = 60 * 1000;

export function shouldLock(enabled: boolean, hiddenAt: number | null, now: number): boolean {
  // A clock that went back proves nothing about the time that passed.
  return enabled && hiddenAt !== null && (now < hiddenAt || now - hiddenAt >= LOCK_AFTER_MS);
}
