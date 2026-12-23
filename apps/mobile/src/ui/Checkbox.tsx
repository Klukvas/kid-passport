import { Check } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, touch, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { Touchable } from './Touchable';

export interface CheckboxProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Also the consent control: unchecked until the person acts; the whole block toggles it. */
export function Checkbox({ label, description, checked, onChange, disabled }: CheckboxProps) {
  const { colors } = useTheme();
  return (
    <Touchable
      role="checkbox"
      aria-label={description ? `${label} ${description}` : label}
      aria-checked={checked}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[styles.row, { backgroundColor: colors.surface }]}
    >
      <View
        style={[
          styles.box,
          {
            borderColor: checked && !disabled ? colors.primary : colors.lineStrong,
            backgroundColor: disabled
              ? colors.surfaceAlt
              : checked
                ? colors.primary
                : colors.surface,
            borderStyle: disabled ? 'dashed' : 'solid',
          },
        ]}
      >
        {checked ? (
          <Check size={18} color={disabled ? colors.inkMuted : colors.onPrimary} aria-hidden />
        ) : null}
      </View>
      <View style={styles.text}>
        <AppText variant="label" color={disabled ? 'inkMuted' : 'ink'}>
          {label}
        </AppText>
        {description ? (
          <AppText variant="caption" color="inkMuted">
            {description}
          </AppText>
        ) : null}
      </View>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touch.minTarget,
    flexDirection: 'row',
    gap: spacing[3],
    padding: spacing[3],
    borderRadius: radii.md,
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: radii.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: spacing[1] },
});
