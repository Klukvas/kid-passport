import { ROLES, type Role } from '../permissions/matrix.js';

export const ACCESS_HEADER = 'X-KP-Access';

export interface AccessFingerprint {
  familyId: string;
  version: number;
  role: Role;
}

/** Sent when there is no membership left; an empty header may be a proxy artefact. */
const NO_MEMBERSHIPS = 'none';

export function formatAccessHeader(entries: readonly AccessFingerprint[]): string {
  if (entries.length === 0) return NO_MEMBERSHIPS;
  return entries.map((e) => `${e.familyId}:${e.version}:${e.role}`).join(',');
}

/** Null for a missing, empty or malformed header: the client must not wipe anything then. */
export function parseAccessHeader(value: string | null | undefined): AccessFingerprint[] | null {
  if (!value) return null;
  if (value === NO_MEMBERSHIPS) return [];
  const entries: AccessFingerprint[] = [];
  for (const part of value.split(',')) {
    const match = /^([0-9a-f-]{36}):(\d+):([A-Z]+)$/i.exec(part.trim());
    const role = ROLES.find((r) => r === match?.[3]);
    if (!match?.[1] || !role) return null;
    entries.push({ familyId: match[1], version: Number(match[2]), role });
  }
  return entries;
}
