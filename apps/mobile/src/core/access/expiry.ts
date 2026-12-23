import { type Role } from '@kp/shared';

export const OFFLINE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Small network time corrections are not a rolled back clock. */
const CLOCK_SKEW_MS = 60 * 1000;

export interface FamilyRecord {
  version: number;
  role: Role;
  /** Device time of the last server response that listed this family. */
  lastContactAt: number;
  /** End of a nanny's access; null when the role has none. */
  expiresAt: number | null;
}

/** Parents keep their cache; everyone else loses it without recent contact with the server. */
export function isCacheExpired(record: FamilyRecord, now: number): boolean {
  if (record.role === 'PARENT') return false;
  return (
    now < record.lastContactAt - CLOCK_SKEW_MS ||
    now - record.lastContactAt > OFFLINE_TTL_MS ||
    (record.expiresAt !== null && now >= record.expiresAt)
  );
}
