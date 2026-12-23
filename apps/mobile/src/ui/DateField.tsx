import { Calendar } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { formatDate } from '../core/i18n/format';
import { DatePicker } from '../core/native/datePicker';
import { radii, spacing, touch, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { Touchable } from './Touchable';

export interface DateFieldProps {
  label: string;
  /** `YYYY-MM-DD` or empty. */
  value: string;
  onChange: (value: string) => void;
  minimum?: string;
  maximum?: string;
  error?: string | null;
  disabled?: boolean;
}

export function DateField({
  label,
  value,
  onChange,
  minimum,
  maximum,
  error,
  disabled = false,
}: DateFieldProps) {
  const { colors } = useTheme();
  const { t } = useText();
  const [open, setOpen] = useState(false);
  const shown = value ? formatDate(value) : t('card.choose');

  return (
    <View style={styles.field}>
      <AppText variant="label" aria-hidden>
        {label}
      </AppText>
      <Touchable
        role="button"
        aria-label={`${label}, ${shown}`}
        aria-disabled={disabled}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[
          styles.box,
          {
            borderColor: error ? colors.danger : colors.lineStrong,
            backgroundColor: disabled ? colors.surfaceAlt : colors.surface,
            borderStyle: disabled ? 'dashed' : 'solid',
          },
        ]}
      >
        <AppText color={value ? 'ink' : 'inkMuted'} style={styles.value}>
          {shown}
        </AppText>
        <Calendar size={20} color={colors.inkMuted} aria-hidden />
      </Touchable>
      {open ? (
        <DatePicker
          label={label}
          value={value}
          minimum={minimum}
          maximum={maximum}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {error ? (
        <AppText variant="caption" color="danger" role="alert" aria-live="polite">
          {error}
        </AppText>
      ) : null}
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
