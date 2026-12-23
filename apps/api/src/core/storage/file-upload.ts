import busboy from 'busboy';
import { type Request } from 'express';
import { type Readable } from 'node:stream';
import { Slots } from '../concurrency/slots.js';
import { ApiError } from '../http/errors.js';

export const FILE_MAX_BYTES = 20 * 1024 * 1024;
const SIGNATURE_BYTES = 12;
/** Enough for the longest text field of an upload in any script. */
const FIELD_MAX_BYTES = 2048;
/** Each upload holds a few parts of the file in memory. The body of one that waits is not read. */
const slots = new Slots({ perKey: 3, total: 24, waitMs: 30_000 });

/** The type is decided by the content; the name and the declared type are ignored. */
export function fileType(head: Buffer): string | null {
  if (head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (head.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export interface UploadRules {
  /** Whose uploads are counted together: the user id. */
  owner: string;
  /** Name of the multipart part that carries the file. */
  file: string;
  accepts: (mimeType: string) => boolean;
  /** Text parts that may precede the file; parts sent after it are not seen. */
  fields?: readonly string[];
}

export interface FileUpload {
  mimeType: string;
  fields: Record<string, string>;
  /** The checked content; fails instead of ending when the upload is too large or cut off. */
  content: AsyncIterable<Buffer>;
  /** Plaintext bytes; final once `content` has ended. */
  size(): number;
}

/**
 * Reads the one file of a multipart body without keeping it: `consume` receives it as it
 * arrives. The request is drained afterwards, so that an error can still be answered.
 */
export async function receiveFile<T>(
  request: Request,
  rules: UploadRules,
  consume: (upload: FileUpload) => Promise<T>,
): Promise<T> {
  if (!request.is('multipart/form-data')) throw new ApiError('FILE_TYPE');
  try {
    return await slots.run(rules.owner, () => receive(request, rules, consume));
  } finally {
    request.resume();
  }
}

async function receive<T>(
  request: Request,
  rules: UploadRules,
  consume: (upload: FileUpload) => Promise<T>,
): Promise<T> {
  // The client gave up while it waited.
  if (request.destroyed) throw new ApiError('VALIDATION');
  const parser = parserFor(request, rules.fields?.length ?? 0);
  const onAbort = () => {
    if (!request.complete) parser.destroy(new ApiError('VALIDATION'));
  };
  try {
    return await new Promise<T>((resolve, reject) => {
      let file: (Readable & { truncated?: boolean }) | undefined;
      let result: Promise<T> | undefined;
      const fields: Record<string, string> = Object.create(null) as Record<string, string>;
      const fail = (error: unknown) => {
        // The whole file is here and may be stored already: what follows it changes nothing.
        if (result && file?.readableEnded) {
          result.then(resolve, reject);
          return;
        }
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
      parser.on('field', (name, value, info) => {
        if (info.valueTruncated) {
          fail(new ApiError('VALIDATION', { fields: [{ path: name, code: 'too_long' }] }));
        } else if (rules.fields?.includes(name)) fields[name] = value;
        else fail(new ApiError('VALIDATION'));
      });
      parser.on('file', (name, stream) => {
        if (name !== rules.file || result) {
          stream.resume();
          return;
        }
        file = stream;
        // Errors reach the consumer through the iteration.
        stream.on('error', () => undefined);
        result = read(stream, rules.accepts, { ...fields }, consume);
        result.catch(reject);
      });
      parser.on('error', fail);
      parser.on('close', () => {
        if (result) result.then(resolve, reject);
        else {
          reject(new ApiError('VALIDATION', { fields: [{ path: rules.file, code: 'required' }] }));
        }
      });
      request.once('close', onAbort);
      request.pipe(parser);
    });
  } finally {
    request.off('close', onAbort);
    request.unpipe(parser);
  }
}

function parserFor(request: Request, fields: number) {
  try {
    return busboy({
      headers: request.headers,
      limits: {
        files: 1,
        fields,
        parts: fields + 1,
        fieldSize: FIELD_MAX_BYTES,
        // One byte over the limit marks the file as truncated.
        fileSize: FILE_MAX_BYTES + 1,
      },
    });
  } catch {
    throw new ApiError('VALIDATION');
  }
}

async function read<T>(
  stream: Readable & { truncated?: boolean },
  accepts: UploadRules['accepts'],
  fields: Record<string, string>,
  consume: (upload: FileUpload) => Promise<T>,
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
  const mimeType = fileType(head);
  if (!mimeType || !accepts(mimeType)) throw new ApiError('FILE_TYPE');
  let size = 0;
  async function* content() {
    const check = (chunk: Buffer) => {
      size += chunk.length;
      if (size > FILE_MAX_BYTES) throw new ApiError('FILE_TOO_LARGE');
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
  return consume({ mimeType, fields, content: content(), size: () => size });
}
