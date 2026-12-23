import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useText } from '../../src/core/i18n/useText';
import { lockEnabled, setLockEnabled } from '../../src/core/lock/useAppLock';
import { biometrics } from '../../src/core/native/biometrics';
import { AppText } from '../../src/ui/AppText';
import { Checkbox } from '../../src/ui/Checkbox';
import { Screen } from '../../src/ui/Screen';

export default function LockSettingsScreen() {
  const { t } = useText();
  const enabled = lockEnabled.use();
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    void biometrics.isAvailable().then(setAvailable);
  }, []);

  return (
    <Screen title={t('settings:appLock')} back>
      <Checkbox
        label={t('settings:appLock')}
        description={
          Platform.OS === 'android'
            ? `${t('settings:appLockHint')} ${t('settings:appLockScreenshots')}`
            : t('settings:appLockHint')
        }
        checked={enabled}
        disabled={available !== true && !enabled}
        onChange={(value) => void setLockEnabled(value)}
      />
      {available === false ? (
        <AppText variant="label" color="inkMuted">
          {t('states.lockUnavailable')}
        </AppText>
      ) : null}
    </Screen>
  );
}
