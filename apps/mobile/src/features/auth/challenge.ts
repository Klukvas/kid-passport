import { createValue } from '../../core/store';

export interface Challenge {
  challengeId: string;
  email: string;
  codeLength: 6 | 12;
  /** When a new code may be requested. */
  resendAt: number;
}

/** Kept in memory: an e-mail address does not belong in a URL or on disk. */
export const challenge = createValue<Challenge | null>(null);
