/**
 * Codes are 6 digits, or 12 after many failed attempts. The long form also takes the store
 * review code, which may contain letters.
 */
export function normaliseCode(text: string, length: 6 | 12): string {
  return length === 6
    ? text.replace(/\D/g, '').slice(0, 6)
    : text.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

export const isCodeComplete = (code: string, length: 6 | 12): boolean =>
  length === 6 ? code.length === 6 : code.length >= 12;
