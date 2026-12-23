import { brand } from '@kp/config';
import { LOCALES } from '@kp/shared';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { currentLocale, setLanguage } from '../../core/i18n';
import { radii, spacing, useTheme } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Segmented } from '../../ui/Segmented';

/** A drawn passport cover; decoration only. */
function Cover() {
  const { colors } = useTheme();
  return (
    <View aria-hidden style={[styles.cover, { backgroundColor: colors.primary }]}>
      <View style={[styles.spine, { backgroundColor: colors.accent }]} />
      <View style={styles.face}>
        <View
          style={[
            styles.window,
            { backgroundColor: colors.primarySoft, borderColor: colors.surface },
          ]}
        >
          <View style={[styles.sun, { backgroundColor: colors.accent }]} />
          <View style={[styles.hill, { backgroundColor: colors.success }]} />
        </View>
        <View style={[styles.line, { backgroundColor: colors.onPrimary }]} />
        <View style={[styles.line, styles.short, { backgroundColor: colors.onPrimary }]} />
      </View>
    </View>
  );
}

export function Welcome() {
  const { t } = useText();
  const router = useRouter();

  return (
    <Screen
      overline={brand.name}
      title={t('auth:welcomeTitle')}
      large
      centered
      footer={<Button label={t('auth:start')} onPress={() => router.push('/email')} />}
    >
      <AppText color="inkMuted">{t('auth:welcomeText')}</AppText>
      <Cover />
      <Segmented
        label={t('auth:chooseLanguage')}
        value={currentLocale()}
        onChange={(locale) => void setLanguage(locale)}
        options={LOCALES.map((locale) => ({ value: locale, label: t(`languages.${locale}`) }))}
      />
      <AppText variant="caption" color="inkMuted">
        {t('disclaimer', { brand: brand.name })}
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cover: {
    alignSelf: 'center',
    flexDirection: 'row',
    width: 150,
    height: 190,
    marginVertical: spacing[2],
    borderTopLeftRadius: radii.sm,
    borderBottomLeftRadius: radii.sm,
    borderTopRightRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
    overflow: 'hidden',
  },
  spine: { width: 14 },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[2] },
  window: {
    width: 80,
    height: 96,
    borderWidth: 3,
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    borderBottomLeftRadius: radii.sm,
    borderBottomRightRadius: radii.sm,
    overflow: 'hidden',
  },
  sun: {
    position: 'absolute',
    top: 24,
    right: 12,
    width: 18,
    height: 18,
    borderRadius: radii.pill,
  },
  hill: {
    position: 'absolute',
    bottom: -36,
    left: -14,
    width: 110,
    height: 70,
    borderRadius: radii.pill,
  },
  line: { width: 80, height: 5, borderRadius: radii.pill, opacity: 0.8 },
  short: { width: 52, opacity: 0.5 },
});
