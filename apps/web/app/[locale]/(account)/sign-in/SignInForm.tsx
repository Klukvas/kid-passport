'use client';

import {
  emailSchema,
  requestCodeResponseSchema,
  verifyCodeSchema,
  webSessionResponseSchema,
} from '@kp/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorKey } from '../../../../lib/api';
import { translator } from '../../../../lib/i18n';
import { type Locale } from '../../../../lib/locale';

const RESEND_AFTER_S = 60;

interface Challenge {
  challengeId: string;
  codeLength: 6 | 12;
  email: string;
}

export function SignInForm({ locale }: { locale: Locale }) {
  const t = translator(locale);
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (failure) {
      const wrongCode =
        challenge !== null &&
        failure instanceof ApiError &&
        ['VALIDATION', 'UNAUTHENTICATED', 'NOT_FOUND'].includes(failure.code);
      setError(wrongCode ? t('auth:codeWrong') : t(errorKey(failure)));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(address: string) {
    const response = await api('/auth/code', {
      method: 'POST',
      body: { email: address, locale },
      schema: requestCodeResponseSchema,
    });
    setChallenge({ ...response, email: address });
    setCode('');
    setWait(RESEND_AFTER_S);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!challenge) {
      const parsed = emailSchema.safeParse(email);
      if (!parsed.success) return setError(t('errors:fields.invalid_email'));
      return void run(() => sendCode(parsed.data));
    }
    void run(async () => {
      const timezone = verifyCodeSchema.shape.timezone.safeParse(
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      await api('/auth/verify', {
        method: 'POST',
        body: {
          challengeId: challenge.challengeId,
          email: challenge.email,
          code: code.replace(/\s/g, ''),
          client: 'web',
          locale,
          ...(timezone.success ? { timezone: timezone.data } : {}),
        },
        schema: webSessionResponseSchema,
      });
      router.push(`/${locale}/account`);
    });
  }

  return (
    <>
      <h1>{challenge ? t('auth:codeTitle') : t('auth:emailTitle')}</h1>
      <p className="muted">
        {challenge ? t('auth:codeSentTo', { email: challenge.email }) : t('auth:emailHint')}
      </p>
      {challenge?.codeLength === 12 ? <p>{t('auth:codeLong', { length: 12 })}</p> : null}
      <form className="form" onSubmit={submit} noValidate>
        {challenge ? (
          <>
            <label htmlFor="code">{t('auth:codeLabel')}</label>
            <input
              key="code"
              id="code"
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode={challenge.codeLength === 6 ? 'numeric' : 'text'}
              aria-invalid={Boolean(error)}
              autoFocus
            />
          </>
        ) : (
          <>
            <label htmlFor="email">{t('auth:emailLabel')}</label>
            <input
              key="email"
              id="email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              aria-invalid={Boolean(error)}
            />
          </>
        )}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="button" type="submit" disabled={busy}>
          {challenge ? t('auth:signIn') : t('auth:sendCode')}
        </button>
      </form>
      {challenge ? (
        <>
          {wait > 0 ? (
            <p className="muted">{t('auth:resendIn', { count: wait })}</p>
          ) : (
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => void run(() => sendCode(challenge.email))}
            >
              {t('auth:resendCode')}
            </button>
          )}
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              setChallenge(null);
              setError(null);
            }}
          >
            {t('auth:changeEmail')}
          </button>
        </>
      ) : null}
    </>
  );
}
