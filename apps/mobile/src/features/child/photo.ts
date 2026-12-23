import { childResponseSchema } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { familyKey } from '../../core/access/persist';
import { type Photo } from '../../core/native/camera';
import { files } from '../../core/native/files';
import { api, queryClient } from '../../core/services';
import { childPath, refreshChildren } from './data';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[at], bytes[at + 1], bytes[at + 2]];
    const triple = (a << 16) | (b << 8) | c;
    const left = bytes.length - at;
    out +=
      ALPHABET[triple >> 18]! +
      ALPHABET[(triple >> 12) & 63]! +
      (left > 1 ? ALPHABET[(triple >> 6) & 63]! : '=') +
      (left > 2 ? ALPHABET[triple & 63]! : '=');
  }
  return out;
}

/** Fetched with the session and kept in memory only: `photo` is not a persisted resource. */
export function usePhoto(familyId: string | undefined, childId: string, hasPhoto: boolean) {
  const query = useQuery({
    queryKey: familyKey(familyId ?? '', 'photo', childId),
    queryFn: async () => {
      const { data, contentType } = await api.download(`${childPath(familyId!, childId)}/photo`, [
        'image/*',
      ]);
      return `data:${contentType ?? 'image/jpeg'};base64,${base64(data)}`;
    },
    enabled: Boolean(familyId) && hasPhoto,
    staleTime: Infinity,
  });
  return hasPhoto ? (query.data ?? null) : null;
}

const photoChanged = async (familyId: string, childId: string) => {
  await queryClient.resetQueries({ queryKey: familyKey(familyId, 'photo', childId) });
  await refreshChildren(familyId);
};

export async function uploadPhoto(familyId: string, childId: string, photo: Photo) {
  const body = new FormData();
  if (Platform.OS === 'web') {
    body.append('photo', await (await fetch(photo.uri)).blob(), 'photo.jpg');
  } else {
    // React Native reads the file itself from this description.
    const file = { uri: photo.uri, name: 'photo.jpg', type: photo.mimeType };
    body.append('photo', file as unknown as Blob);
  }
  await api.upload(`${childPath(familyId, childId)}/photo`, {
    method: 'PUT',
    body,
    schema: childResponseSchema,
  });
  // The re-encoded copy was only needed for the upload.
  if (Platform.OS !== 'web') await files.deletePrivate(photo.uri).catch(() => undefined);
  await photoChanged(familyId, childId);
}

export async function removePhoto(familyId: string, childId: string) {
  await api.request(`${childPath(familyId, childId)}/photo`, { method: 'DELETE' });
  await photoChanged(familyId, childId);
}
