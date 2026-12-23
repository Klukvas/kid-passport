'use client';

import { csrfResponseSchema } from '@kp/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, errorKey } from '../../../../lib/api';
import { translator } from '../../../../lib/i18n';
import { type Locale } from '../../../../lib/locale';

const fetchToken = async () => (await api('/auth/csrf', { schema: csrfResponseSchema })).csrfToken;
const unauthorised = (failure: unknown) => failure instanceof ApiError && failure.status === 401;

export function Account({ locale }: { locale: Locale }) {
  const t = translator(locale);
  const router = useRouter();
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [leaving, setLeaving] = useState(false);

  const load = useCallback(
    () =>
      fetchToken().then(
        (token) => setCsrfToken(token),
        (failure: unknown) => {
          if (unauthorised(failure)) router.replace(`/${locale}/sign-in`);
          else setError(failure);
        },
      ),
    [locale, router],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    setLeaving(true);
    setError(null);
    try {
      // The page may not have got a token when it loaded.
      await api('/auth/logout', { method: 'POST', csrfToken: csrfToken ?? (await fetchToken()) });
    } catch (failure) {
      if (!unauthorised(failure)) {
        setError(failure);
        setLeaving(false);
        return;
      }
    }
    window.location.replace(`/${locale}/sign-in`);
  }

  return (
    <>
      <h1>{t('screens.account')}</h1>
      {error ? (
        <p className="error" role="alert">
          {t(errorKey(error))}
        </p>
      ) : null}
      {csrfToken ? <p className="muted">{t('states.notReady')}</p> : null}
      {!csrfToken && !error ? <p className="muted">{t('states.loading')}</p> : null}
      {!csrfToken && error ? (
        <button
          className="button"
          type="button"
          onClick={() => {
            setError(null);
            void load();
          }}
        >
          {t('actions.retry')}
        </button>
      ) : null}
      {csrfToken || error ? (
        <button
          className="button secondary"
          type="button"
          disabled={leaving}
          aria-busy={leaving}
          onClick={() => void signOut()}
        >
          {leaving ? t('auth:signingOut') : t('auth:signOut')}
        </button>
      ) : null}
    </>
  );
}
