import { useEffect, useState } from 'react';
import { useText } from '../../src/core/i18n/useText';
import { lockEnabled, setLockEnabled } from '../../src/core/lock/useAppLock';
import { biometrics } from '../../src/core/native/biometrics';
import { Checkbox } from '../../src/ui/Checkbox';
import { Screen } from '../../src/ui/Screen';

export default function LockSettingsScreen() {
  const { t } = useText();
  const enabled = lockEnabled.use();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    void biometrics.isAvailable().then(setAvailable);
  }, []);

  return (
    <Screen title={t('settings:appLock')} back>
      <Checkbox
        label={t('settings:appLock')}
        description={t('settings:appLockHint')}
        checked={enabled}
        disabled={!available && !enabled}
        onChange={(value) => void setLockEnabled(value)}
      />
    </Screen>
  );
}
