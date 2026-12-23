import { emailSchema } from '@kp/shared';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { errorMessageKey } from '../../core/api/errors';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { TextField } from '../../ui/TextField';
import { requestCode } from './api';
import { challenge } from './challenge';

export function EmailForm() {
  const { t } = useText();
  const router = useRouter();
  const [email, setEmail] = useState(challenge.get()?.email ?? '');
  const [invalid, setInvalid] = useState(false);
  const send = useMutation({ mutationFn: requestCode, onSuccess: () => router.push('/code') });

  const submit = () => {
    const parsed = emailSchema.safeParse(email);
    setInvalid(!parsed.success);
    if (parsed.success && !send.isPending) send.mutate(parsed.data);
  };

  const error = invalid
    ? t('errors:fields.invalid_email')
    : send.error
      ? t(errorMessageKey(send.error))
      : null;

  return (
    <Screen
      title={t('auth:emailTitle')}
      back
      footer={
        <Button
          label={t('auth:sendCode')}
          loading={send.isPending}
          loadingLabel={t('auth:sendingCode')}
          onPress={submit}
        />
      }
    >
      <AppText color="inkMuted">{t('auth:emailHint')}</AppText>
      <TextField
        label={t('auth:emailLabel')}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setInvalid(false);
          send.reset();
        }}
        error={error}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        inputMode="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={submit}
      />
    </Screen>
  );
}
