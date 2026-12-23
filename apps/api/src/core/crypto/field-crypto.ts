import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/** What the Prisma client accepts and returns for `Bytes` columns. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** `table` is the database table, `column` the Prisma field, e.g. children / firstNameEnc. */
export interface FieldRef {
  table: string;
  column: string;
  rowId: string;
}

const VERSION = 1;
const NONCE = 12;
const TAG = 16;

export class DecryptionError extends Error {
  constructor() {
    super('ciphertext failed authentication');
    this.name = 'DecryptionError';
  }
}

export function derive(key: Buffer, info: string, salt: Uint8Array = Buffer.alloc(0)): Buffer {
  return Buffer.from(hkdfSync('sha256', key, salt, info, 32));
}

/** Layout: version(1) | nonce(12) | ciphertext | tag(16). */
export function seal(key: Buffer, aad: string, plaintext: Uint8Array): Bytes {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad));
  const parts = [Buffer.from([VERSION]), nonce, cipher.update(plaintext), cipher.final()];
  return new Uint8Array(Buffer.concat([...parts, cipher.getAuthTag()]));
}

export function open(key: Buffer, aad: string, data: Uint8Array): Buffer {
  if (data.length < 1 + NONCE + TAG || data[0] !== VERSION) throw new DecryptionError();
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(1, 1 + NONCE), {
    authTagLength: TAG,
  });
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(data.subarray(data.length - TAG));
  try {
    return Buffer.concat([
      decipher.update(data.subarray(1 + NONCE, data.length - TAG)),
      decipher.final(),
    ]);
  } catch {
    throw new DecryptionError();
  }
}

export function fieldAad(familyId: string, ref: FieldRef): string {
  // Ids arrive from URLs in any case and from the database in lower case.
  return `kp|v1|${familyId.toLowerCase()}|${ref.table}|${ref.column}|${ref.rowId.toLowerCase()}`;
}
