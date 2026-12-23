/**
 * Codes are 6 digits, or 12 after many failed attempts. The long form also takes the store
 * review code, which may contain letters.
 */
export function normaliseCode(text: string, length: 6 | 12): string {
  return text.replace(/\D/g, '').slice(0, length);
}

export const isCodeComplete = (code: string, length: 6 | 12) => code.length === length;
