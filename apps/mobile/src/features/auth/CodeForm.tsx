import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { ApiError, errorMessageKey } from '../../core/api/errors';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { CodeField } from '../../ui/CodeField';
import { isCodeComplete } from '../../ui/codeInput';
import { Screen } from '../../ui/Screen';
import { useToast } from '../../ui/Toast';
import { requestCode, verifyCode } from './api';
import { challenge, type Challenge } from './challenge';

const WRONG_CODE = new Set(['VALIDATION', 'UNAUTHENTICATED', 'NOT_FOUND']);

export function CodeForm() {
  const current = challenge.use();
  // Reached without asking for a code, for example after a reload.
  return current ? <Form current={current} /> : <Redirect href="/email" />;
}

function Form({ current }: { current: Challenge }) {
  const { challengeId, email, codeLength, resendAt } = current;
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.round((resendAt - now) / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const verify = useMutation({
    mutationFn: (value: string) => verifyCode(challengeId, email, value),
  });
  const resend = useMutation({
    mutationFn: () => requestCode(email),
    onSuccess: () => {
      setCode('');
      verify.reset();
      toast({ message: t('auth:codeSent') });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.retryAfter) {
        challenge.set({ ...current, resendAt: Date.now() + error.retryAfter * 1000 });
      }
    },
  });

  const submit = (value: string) => {
    if (isCodeComplete(value, codeLength) && !verify.isPending) verify.mutate(value);
  };

  const failure = verify.error ?? resend.error;
  const error = !failure
    ? null
    : failure === verify.error && failure instanceof ApiError && WRONG_CODE.has(failure.code)
      ? t('auth:codeWrong')
      : t(errorMessageKey(failure));

  return (
    <Screen
      title={t('auth:codeTitle')}
      back
      footer={
        <>
          <Button
            label={t('auth:signIn')}
            loading={verify.isPending}
            loadingLabel={t('auth:signingIn')}
            disabled={!isCodeComplete(code, codeLength)}
            onPress={() => submit(code)}
          />
          <Button label={t('auth:changeEmail')} variant="ghost" onPress={() => router.back()} />
        </>
      }
    >
      <AppText color="inkMuted">{t('auth:codeSentTo', { email })}</AppText>
      {codeLength === 12 ? <AppText>{t('auth:codeLong', { length: codeLength })}</AppText> : null}
      <CodeField
        label={t('auth:codeLabel')}
        length={codeLength}
        value={code}
        error={error}
        autoFocus
        onChange={(value) => {
          setCode(value);
          verify.reset();
          // A six digit code is complete as typed, pasted or filled in by the system.
          if (codeLength === 6) submit(value);
        }}
        onSubmitEditing={() => submit(code)}
      />
      {wait > 0 ? (
        <AppText variant="label" color="inkMuted">
          {t('auth:resendIn', { count: wait })}
        </AppText>
      ) : (
        <Button
          label={t('auth:resendCode')}
          variant="secondary"
          loading={resend.isPending}
          loadingLabel={t('auth:sendingCode')}
          onPress={() => resend.mutate()}
        />
      )}
    </Screen>
  );
}
