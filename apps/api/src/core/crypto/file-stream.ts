import { createCipheriv, createDecipheriv } from 'node:crypto';
import { DecryptionError } from './field-crypto.js';

/** Plaintext bytes per chunk; every chunk carries its own tag. */
export const CHUNK_SIZE = 64 * 1024;
const TAG = 16;

export function cipherSizeOf(plainSize: number): number {
  return plainSize + TAG * Math.max(1, Math.ceil(plainSize / CHUNK_SIZE));
}

/** Chunk index and "last" flag: reordering, truncation and appending break authentication. */
function nonce(index: number, last: boolean): Buffer {
  const out = Buffer.alloc(12);
  out.writeUInt32BE(index, 7);
  out[11] = last ? 1 : 0;
  return out;
}

/** Splits a byte stream into `size` pieces and tells which one is the last. */
async function* chunked(
  source: AsyncIterable<Uint8Array>,
  size: number,
): AsyncGenerator<{ piece: Buffer; index: number; last: boolean }> {
  let pending: Buffer[] = [];
  let length = 0;
  let index = 0;
  for await (const data of source) {
    pending.push(Buffer.from(data));
    length += data.length;
    if (length <= size) continue;
    let buffer = Buffer.concat(pending);
    while (buffer.length > size) {
      yield { piece: buffer.subarray(0, size), index: index++, last: false };
      buffer = buffer.subarray(size);
    }
    pending = [buffer];
    length = buffer.length;
  }
  yield { piece: Buffer.concat(pending), index, last: true };
}

export async function* encryptChunks(
  source: AsyncIterable<Uint8Array>,
  key: Buffer,
): AsyncGenerator<Buffer> {
  for await (const { piece, index, last } of chunked(source, CHUNK_SIZE)) {
    const cipher = createCipheriv('aes-256-gcm', key, nonce(index, last));
    yield Buffer.concat([cipher.update(piece), cipher.final(), cipher.getAuthTag()]);
  }
}

/** Only authenticated chunks are ever yielded. */
export async function* decryptChunks(
  source: AsyncIterable<Uint8Array>,
  key: Buffer,
): AsyncGenerator<Buffer> {
  for await (const { piece, index, last } of chunked(source, CHUNK_SIZE + TAG)) {
    if (piece.length < TAG) throw new DecryptionError();
    const decipher = createDecipheriv('aes-256-gcm', key, nonce(index, last), {
      authTagLength: TAG,
    });
    decipher.setAuthTag(piece.subarray(piece.length - TAG));
    let plain: Buffer;
    try {
      plain = Buffer.concat([
        decipher.update(piece.subarray(0, piece.length - TAG)),
        decipher.final(),
      ]);
    } catch {
      throw new DecryptionError();
    }
    yield plain;
  }
}
