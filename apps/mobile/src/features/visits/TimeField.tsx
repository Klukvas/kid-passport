import { Clock } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { TimePicker } from '../../core/native/datePicker';
import { radii, spacing, touch, useTheme } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { TextField } from '../../ui/TextField';
import { Touchable } from '../../ui/Touchable';
import { FormError } from '../child/ui';
import { parseTime } from './time';

export interface TimeFieldProps {
  label: string;
  /** What was typed or picked, or empty. */
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
}

/** The system clock on devices; typed text, tidied on leaving, where there is none. */
export function TimeField({ label, value, onChange, invalid }: TimeFieldProps) {
  const { t } = useText();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const error = invalid ? t('visits:timeInvalid') : null;

  if (!TimePicker) {
    return (
      <TextField
        label={label}
        placeholder={t('visits:timeFormat')}
        value={value}
        onChangeText={onChange}
        onBlur={() => {
          const parsed = parseTime(value);
          if (parsed && parsed !== value) onChange(parsed);
        }}
        error={error}
        inputMode="numeric"
      />
    );
  }
  const shown = value || t('card.choose');
  return (
    <View style={styles.field}>
      <AppText variant="label" aria-hidden>
        {label}
      </AppText>
      <Touchable
        role="button"
        aria-label={`${label}, ${shown}`}
        onPress={() => setOpen(true)}
        style={[
          styles.box,
          {
            borderColor: error ? colors.danger : colors.lineStrong,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <AppText color={value ? 'ink' : 'inkMuted'} style={styles.value}>
          {shown}
        </AppText>
        <Clock size={20} color={colors.inkMuted} aria-hidden />
      </Touchable>
      {open ? (
        <TimePicker
          label={label}
          value={value}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {open && Platform.OS === 'ios' ? (
        <Button
          label={t('actions.done')}
          variant="secondary"
          onPress={() => {
            if (!value) onChange('09:00');
            setOpen(false);
          }}
        />
      ) : null}
      {value ? (
        <Button label={t('visits:clearTime')} variant="ghost" onPress={() => onChange('')} />
      ) : null}
      <FormError message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[2] },
  box: {
    minHeight: touch.control,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  value: { flex: 1 },
});
