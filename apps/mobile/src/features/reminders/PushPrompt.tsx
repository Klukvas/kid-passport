import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { secureStore } from '../../core/native/secureStore';
import { radii, spacing, useTheme } from '../../core/theme';
import { AppText, Heading } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { useSubmit } from '../child/forms';
import { usePermission } from './permission';
import { PROMPT_KEY } from './state';

/**
 * Explains before the system asks. Shown where there is something to be reminded of, never at
 * the first start.
 */
export function PushPrompt({ familyId }: { familyId: string }) {
  const { t } = useText();
  const { colors } = useTheme();
  const { permission, ask } = usePermission(familyId);
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const allow = useSubmit(ask);

  useEffect(() => {
    void secureStore.get(PROMPT_KEY).then(
      (value) => setDismissed(value === '1'),
      () => setDismissed(true),
    );
  }, []);

  if (permission !== 'undetermined' || dismissed !== false) return null;
  return (
    <View style={[styles.card, { backgroundColor: colors.primarySoft }]}>
      <Heading variant="heading" color="onPrimarySoft">
        {t('reminders:promptTitle')}
      </Heading>
      <AppText variant="label" color="onPrimarySoft">
        {t('reminders:promptText')}
      </AppText>
      <Button label={t('reminders:allow')} loading={allow.pending} onPress={() => allow.submit()} />
      <Button
        label={t('reminders:notNow')}
        variant="secondary"
        onPress={() => {
          setDismissed(true);
          void secureStore.set(PROMPT_KEY, '1');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3], padding: spacing[4], borderRadius: radii.md },
});
