import { type Readable } from 'node:stream';
import { type FamilyCipher } from '../crypto/family-crypto.service.js';
import { DecryptionError } from '../crypto/field-crypto.js';
import { type Storage } from './storage.js';

export interface EncryptedObject {
  id: string;
  storageKey: string;
  salt: Uint8Array;
  cipherSize: bigint | number;
}

/** Plaintext of a stored file. A wrong object length is rejected before the first byte. */
export async function readEncrypted(
  storage: Storage,
  cipher: FamilyCipher,
  file: EncryptedObject,
): Promise<Readable> {
  if ((await storage.size(file.storageKey)) !== Number(file.cipherSize))
    throw new DecryptionError();
  const source = await storage.get(file.storageKey);
  const plain = cipher.decryptFile(file.id, file.salt, source);
  // Until the first read nothing else listens to the source or closes it.
  source.once('error', (error) => plain.destroy(error));
  plain.once('close', () => source.destroy());
  return plain;
}
