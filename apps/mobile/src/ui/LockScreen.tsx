import { brand } from '@kp/config';
import { Lock } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { unlock } from '../core/lock/useAppLock';
import { signOut } from '../core/services';
import { spacing, useTheme } from '../core/theme';
import { Heading } from './AppText';
import { Button } from './Button';

/** Covers the app in the task switcher. */
export function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View aria-hidden style={[styles.cover, { backgroundColor: colors.bg }]}>
      <Heading center>{brand.name}</Heading>
    </View>
  );
}

export function LockScreen() {
  const { colors } = useTheme();
  const { t } = useText();
  return (
    <View aria-modal style={[styles.cover, { backgroundColor: colors.bg }]}>
      <Lock size={36} color={colors.primary} aria-hidden />
      <Heading center>{brand.name}</Heading>
      <View style={styles.actions}>
        <Button
          label={t('settings:unlock')}
          onPress={() => void unlock(t('settings:unlockPrompt'), t('actions.cancel'))}
        />
        {/* The way out when the device no longer has a biometric or passcode. */}
        <Button label={t('auth:signOut')} variant="ghost" onPress={() => void signOut()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[4],
    padding: spacing[5],
  },
  actions: {
    alignSelf: 'stretch',
    maxWidth: 360,
    width: '100%',
    marginHorizontal: 'auto',
    gap: spacing[2],
  },
});
