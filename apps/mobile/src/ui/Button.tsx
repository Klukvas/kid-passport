import { type ColorRole } from '@kp/shared';
import { type LucideIcon } from 'lucide-react-native';
import { type Ref } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { radii, spacing, touch, useTheme } from '../core/theme';
import { type ViewRef } from './reveal';
import { AppText } from './AppText';
import { Touchable } from './Touchable';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerFilled';

const LOOK: Record<ButtonVariant, { fill?: ColorRole; border?: ColorRole; text: ColorRole }> = {
  primary: { fill: 'primary', text: 'onPrimary' },
  secondary: { fill: 'surface', border: 'lineStrong', text: 'ink' },
  ghost: { text: 'primary' },
  danger: { border: 'danger', text: 'danger' },
  dangerFilled: { fill: 'danger', text: 'onDanger' },
};

export interface ButtonProps {
  label: string;
  /** Read out instead of the label, to tell equal buttons of a list apart. */
  accessibilityLabel?: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: LucideIcon;
  disabled?: boolean;
  loading?: boolean;
  /** A progress verb shown while loading. */
  loadingLabel?: string;
  ref?: Ref<ViewRef>;
}

export function Button({
  label,
  accessibilityLabel,
  onPress,
  variant = 'primary',
  icon: Icon,
  disabled = false,
  loading = false,
  loadingLabel,
  ref,
}: ButtonProps) {
  const { colors } = useTheme();
  const look = LOOK[variant];
  const text: ColorRole = disabled ? 'inkMuted' : look.text;
  const shown = loading && loadingLabel ? loadingLabel : label;
  const fill = disabled ? colors.line : look.fill ? colors[look.fill] : undefined;
  const border = !disabled && look.border ? colors[look.border] : 'transparent';

  return (
    <Touchable
      {...(ref ? { ref } : {})}
      role="button"
      aria-label={loading ? shown : (accessibilityLabel ?? shown)}
      aria-disabled={disabled || loading}
      aria-busy={loading}
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.button, { backgroundColor: fill, borderColor: border }]}
    >
      <View style={styles.content}>
        {loading ? <ActivityIndicator color={colors[text]} /> : null}
        {Icon && !loading ? <Icon size={20} color={colors[text]} aria-hidden /> : null}
        <AppText variant="bodyStrong" color={text} center style={styles.label}>
          {shown}
        </AppText>
      </View>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touch.control,
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[3],
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  label: { flexShrink: 1 },
});
