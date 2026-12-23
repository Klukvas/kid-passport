import { createHash, randomBytes } from 'node:crypto';

export const ACCESS_TTL_MS = 15 * 60_000;
export const REFRESH_TTL_MS = 60 * 86_400_000;
export const SESSION_MAX_MS = 365 * 86_400_000;
export const WEB_SESSION_MS = 14 * 86_400_000;

/** Opaque token; only its SHA-256 is stored. */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token).digest());
}
