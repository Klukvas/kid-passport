import { type Request } from 'express';
import { FILE_MAX_BYTES, receiveFile, type FileUpload } from '../../core/storage/file-upload.js';

export const PHOTO_MAX_BYTES = FILE_MAX_BYTES;

/** A photo is a picture: the other types of the shared upload are refused. */
export const receivePhoto = <T>(
  request: Request,
  owner: string,
  consume: (upload: FileUpload) => Promise<T>,
): Promise<T> =>
  receiveFile(
    request,
    { owner, file: 'photo', accepts: (mimeType) => mimeType.startsWith('image/') },
    consume,
  );
