import { userSchema } from '@kp/shared';
import { Platform } from 'react-native';
import { z } from 'zod';
import { currentLocale } from '../../core/i18n';
import { notifications } from '../../core/native/notifications';
import { api, session } from '../../core/services';

/**
 * Who reminds this device: the server through a push token, or the device itself because it has
 * none. `unknown` until that has been settled with the server.
 */
export type Delivery = 'push' | 'local' | 'unknown';

let delivery: Delivery = 'unknown';
export const currentDelivery = () => delivery;
export const forgetDelivery = () => {
  delivery = 'unknown';
};

/** The server drops the token by itself when the session ends. */
export async function registerDevice(signal?: AbortSignal): Promise<Delivery> {
  const generation = session.generation();
  const permission = await notifications.permission();
  // Never asked: there is nothing to register or to withdraw.
  if (permission === 'undetermined') return (delivery = 'local');
  let token: string | null = null;
  if (permission === 'granted') token = await notifications.pushToken().catch(() => null);
  if (signal?.aborted || session.generation() !== generation) return delivery;
  await api.request('/me/devices/current', {
    method: 'PUT',
    body: {
      platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
      expoPushToken: token,
    },
    schema: z.object({}),
    ...(signal ? { signal } : {}),
  });
  if (session.generation() === generation) delivery = token ? 'push' : 'local';
  return delivery;
}

export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const fetchMe = (signal?: AbortSignal) =>
  api.request('/me', { schema: userSchema, ...(signal ? { signal } : {}) });

/** Reminders arrive in the zone and the language of the phone, also after they change. */
export async function syncProfile(signal?: AbortSignal): Promise<void> {
  const me = await fetchMe(signal);
  const timezone = deviceTimeZone();
  const locale = currentLocale();
  if (me.timezone === timezone && me.locale === locale) return;
  if (signal?.aborted) return;
  await api.request('/me', {
    method: 'PATCH',
    body: { timezone, locale },
    schema: userSchema,
    ...(signal ? { signal } : {}),
  });
}
