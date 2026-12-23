import {
  mobileSessionResponseSchema,
  requestCodeResponseSchema,
  verifyCodeSchema,
} from '@kp/shared';
import * as Device from 'expo-device';
import { currentLocale } from '../../core/i18n';
import { api, signIn } from '../../core/services';
import { challenge } from './challenge';

export const RESEND_AFTER_MS = 60 * 1000;

export async function requestCode(email: string): Promise<void> {
  const response = await api.request('/auth/code', {
    method: 'POST',
    auth: false,
    body: { email, locale: currentLocale() },
    schema: requestCodeResponseSchema,
  });
  challenge.set({ ...response, email, resendAt: Date.now() + RESEND_AFTER_MS });
}

export async function verifyCode(challengeId: string, email: string, code: string): Promise<void> {
  const timezone = verifyCodeSchema.shape.timezone.safeParse(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const response = await api.request('/auth/verify', {
    method: 'POST',
    auth: false,
    body: {
      challengeId,
      email,
      code,
      client: 'mobile',
      locale: currentLocale(),
      ...(timezone.success ? { timezone: timezone.data } : {}),
      ...(Device.modelName ? { deviceLabel: Device.modelName.slice(0, 80) } : {}),
    },
    schema: mobileSessionResponseSchema,
  });
  await signIn(response);
  challenge.set(null);
}
