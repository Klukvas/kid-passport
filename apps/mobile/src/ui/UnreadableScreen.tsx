import { TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { loadLock } from '../core/lock/useAppLock';
import { bootstrap, eraseDevice } from '../core/services';
import { spacing, useTheme } from '../core/theme';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Sheet } from './Sheet';

async function retry(): Promise<void> {
  await loadLock();
  await bootstrap();
}

/** Shown while the keychain cannot be read: try again, or give the device up. */
export function UnreadableScreen() {
  const { colors } = useTheme();
  const { t } = useText();
  const [asking, setAsking] = useState(false);
  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <EmptyState
        icon={TriangleAlert}
        title={t('states.loadFailed')}
        action={{ label: t('actions.retry'), onPress: () => void retry() }}
      />
      <Button label={t('erase.action')} variant="ghost" onPress={() => setAsking(true)} />
      <Sheet
        visible={asking}
        onClose={() => setAsking(false)}
        title={t('erase.title')}
        text={t('erase.text')}
      >
        <Button
          label={t('erase.confirm')}
          variant="dangerFilled"
          onPress={() => {
            setAsking(false);
            void eraseDevice();
          }}
        />
        <Button label={t('actions.cancel')} variant="secondary" onPress={() => setAsking(false)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', gap: spacing[3], padding: spacing[5] },
});
