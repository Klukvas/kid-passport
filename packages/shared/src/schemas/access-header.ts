import { ROLES, type Role } from '../permissions/matrix.js';

export const ACCESS_HEADER = 'X-KP-Access';

export interface AccessFingerprint {
  familyId: string;
  version: number;
  role: Role;
}

export function formatAccessHeader(entries: readonly AccessFingerprint[]): string {
  return entries.map((e) => `${e.familyId}:${e.version}:${e.role}`).join(',');
}

/** Null for a missing or malformed header: the client must not wipe anything then. */
export function parseAccessHeader(value: string | null | undefined): AccessFingerprint[] | null {
  if (value === null || value === undefined) return null;
  if (value === '') return [];
  const entries: AccessFingerprint[] = [];
  for (const part of value.split(',')) {
    const match = /^([0-9a-f-]{36}):(\d+):([A-Z]+)$/i.exec(part.trim());
    const role = ROLES.find((r) => r === match?.[3]);
    if (!match?.[1] || !role) return null;
    entries.push({ familyId: match[1], version: Number(match[2]), role });
  }
  return entries;
}
