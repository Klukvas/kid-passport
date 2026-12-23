'use client';

import { csrfResponseSchema } from '@kp/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiError, errorKey } from '../../../../lib/api';
import { translator } from '../../../../lib/i18n';
import { type Locale } from '../../../../lib/locale';

export function Account({ locale }: { locale: Locale }) {
  const t = translator(locale);
  const router = useRouter();
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api('/auth/csrf', { schema: csrfResponseSchema }).then(
      (response) => setCsrfToken(response.csrfToken),
      (failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 401) {
          router.replace(`/${locale}/sign-in`);
        } else setError(failure);
      },
    );
  }, [locale, router]);

  async function signOut(token: string) {
    try {
      await api('/auth/logout', { method: 'POST', csrfToken: token });
      router.replace(`/${locale}/sign-in`);
    } catch (failure) {
      setError(failure);
    }
  }

  return (
    <>
      <h1>{t('screens.account')}</h1>
      {error ? (
        <p className="error" role="alert">
          {t(errorKey(error))}
        </p>
      ) : null}
      {csrfToken ? (
        <>
          <p className="muted">{t('states.notReady')}</p>
          <button
            className="button secondary"
            type="button"
            onClick={() => void signOut(csrfToken)}
          >
            {t('auth:signOut')}
          </button>
        </>
      ) : error ? null : (
        <p className="muted">{t('states.loading')}</p>
      )}
    </>
  );
}
