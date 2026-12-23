'use client';

import {
  emailSchema,
  requestCodeResponseSchema,
  verifyCodeSchema,
  webSessionResponseSchema,
} from '@kp/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorKey, isWrongCode } from '../../../../lib/api';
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
  const input = useRef<HTMLInputElement>(null);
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

  // The button was disabled while busy, so the focus has to be put back where the mistake is.
  useEffect(() => {
    if (error && !busy) input.current?.focus();
  }, [error, busy]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (failure) {
      setError(
        challenge !== null && isWrongCode(failure) ? t('auth:codeWrong') : t(errorKey(failure)),
      );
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
          code: code.replace(/\D/g, ''),
          client: 'web',
          locale,
          ...(timezone.success ? { timezone: timezone.data } : {}),
        },
        schema: webSessionResponseSchema,
      });
      // A full load, so that the header and other server parts see the session.
      window.location.assign(`/${locale}/account`);
    });
  }

  return (
    <>
      <h1>{challenge ? t('auth:codeTitle') : t('auth:emailTitle')}</h1>
      <p className="muted lines">
        {challenge ? t('auth:codeSentTo', { email: challenge.email }) : t('auth:emailHint')}
      </p>
      {challenge?.codeLength === 12 ? <p>{t('auth:codeLong', { length: 12 })}</p> : null}
      <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
        {challenge ? (
          <>
            <label htmlFor="code">{t('auth:codeLabel')}</label>
            <input
              key="code"
              id="code"
              ref={input}
              aria-describedby={error ? 'form-error' : undefined}
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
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
              ref={input}
              aria-describedby={error ? 'form-error' : undefined}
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
          <p className="error" role="alert" id="form-error">
            {error}
          </p>
        ) : null}
        <button className="button" type="submit" disabled={busy}>
          {busy
            ? t(challenge ? 'auth:signingIn' : 'auth:sendingCode')
            : t(challenge ? 'auth:signIn' : 'auth:sendCode')}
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
