import { type Readable } from 'node:stream';

export const STORAGE = Symbol('STORAGE');

/** Holds ciphertext only, under random names without personal data. */
export interface Storage {
  put(key: string, content: Readable): Promise<void>;
  get(key: string): Promise<Readable>;
  /** Null when there is no such object. */
  size(key: string): Promise<number | null>;
  /** Deleting a missing object succeeds. */
  delete(key: string): Promise<void>;
}

export function assertStorageKey(key: string): void {
  if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(key)) throw new Error('invalid storage key');
}
