import busboy from 'busboy';
import { type Request } from 'express';
import { type Readable } from 'node:stream';
import { ApiError } from '../../core/http/errors.js';

export const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const FIELD = 'photo';
const SIGNATURE_BYTES = 12;

/** The type is decided by the content; the name and the declared type are ignored. */
export function photoType(head: Buffer): string | null {
  if (head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export interface PhotoUpload {
  mimeType: string;
  /** The checked content; fails instead of ending when the upload is too large or cut off. */
  content: AsyncIterable<Buffer>;
  /** Plaintext bytes; final once `content` has ended. */
  size(): number;
}

/**
 * Reads the one file of a multipart body without keeping it: `consume` receives it as it
 * arrives. The request is drained afterwards, so that an error can still be answered.
 */
export async function receivePhoto<T>(
  request: Request,
  consume: (upload: PhotoUpload) => Promise<T>,
): Promise<T> {
  if (!request.is('multipart/form-data')) throw new ApiError('FILE_TYPE');
  const parser = parserFor(request);
  const onAbort = () => {
    if (!request.complete) parser.destroy(new ApiError('VALIDATION'));
  };
  try {
    return await new Promise<T>((resolve, reject) => {
      let file: (Readable & { truncated?: boolean }) | undefined;
      let result: Promise<T> | undefined;
      const fail = (error: unknown) => {
        const reason = error instanceof ApiError ? error : new ApiError('VALIDATION');
        file?.destroy(reason);
        // The consumer cleans up first, so nothing is left behind when the answer goes out.
        if (result)
          void result.then(
            () => reject(reason),
            () => reject(reason),
          );
        else reject(reason);
      };
      parser.on('file', (name, stream) => {
        if (name !== FIELD || result) {
          stream.resume();
          return;
        }
        file = stream;
        // Errors reach the consumer through the iteration.
        stream.on('error', () => undefined);
        result = read(stream, consume);
        result.catch(reject);
      });
      parser.on('error', fail);
      parser.on('close', () => {
        if (result) result.then(resolve, reject);
        else reject(new ApiError('VALIDATION', { fields: [{ path: FIELD, code: 'required' }] }));
      });
      request.once('close', onAbort);
      request.pipe(parser);
    });
  } finally {
    request.off('close', onAbort);
    request.unpipe(parser);
    request.resume();
  }
}

function parserFor(request: Request) {
  try {
    return busboy({
      headers: request.headers,
      // One byte over the limit marks the file as truncated.
      limits: { files: 1, fields: 0, parts: 1, fileSize: PHOTO_MAX_BYTES + 1 },
    });
  } catch {
    throw new ApiError('VALIDATION');
  }
}

async function read<T>(
  stream: Readable & { truncated?: boolean },
  consume: (upload: PhotoUpload) => Promise<T>,
): Promise<T> {
  const chunks = stream.iterator({ destroyOnReturn: false }) as AsyncIterator<Buffer>;
  // The source fails only when the body is broken or cut off.
  const nextChunk = () =>
    chunks.next().catch(() => {
      throw new ApiError('VALIDATION');
    });
  let head = Buffer.alloc(0);
  let ended = false;
  while (head.length < SIGNATURE_BYTES && !ended) {
    const next = await nextChunk();
    if (next.done) ended = true;
    else head = Buffer.concat([head, next.value]);
  }
  const mimeType = photoType(head);
  if (!mimeType) throw new ApiError('FILE_TYPE');
  let size = 0;
  async function* content() {
    const check = (chunk: Buffer) => {
      size += chunk.length;
      if (size > PHOTO_MAX_BYTES) throw new ApiError('FILE_TOO_LARGE');
      return chunk;
    };
    yield check(head);
    while (!ended) {
      const next = await nextChunk();
      if (next.done) ended = true;
      else yield check(next.value);
    }
    if (stream.truncated) throw new ApiError('FILE_TOO_LARGE');
  }
  return consume({ mimeType, content: content(), size: () => size });
}
