import { type ColorRole } from '@kp/shared';
import { type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText } from './AppText';

export type BadgeVariant = 'warn' | 'info' | 'ok' | 'bad' | 'off' | 'outline';

const LOOK: Record<BadgeVariant, { fill?: ColorRole; border?: ColorRole; text: ColorRole }> = {
  warn: { fill: 'accent', text: 'onAccent' },
  info: { fill: 'primarySoft', text: 'onPrimarySoft' },
  ok: { fill: 'successSoft', text: 'success' },
  bad: { fill: 'dangerSoft', text: 'danger' },
  off: { border: 'lineStrong', text: 'inkMuted' },
  outline: { border: 'ink', text: 'ink' },
};

export interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  icon?: LucideIcon;
  /** Text and border colour for an outline badge on a coloured cover. */
  onColor?: ColorRole;
}

export function Badge({ label, variant = 'info', icon: Icon, onColor }: BadgeProps) {
  const { colors } = useTheme();
  const look = LOOK[variant];
  const text = variant === 'outline' && onColor ? onColor : look.text;
  const border = variant === 'outline' && onColor ? onColor : look.border;
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: look.fill ? colors[look.fill] : undefined,
          borderColor: border ? colors[border] : 'transparent',
          borderStyle: variant === 'off' ? 'dashed' : 'solid',
        },
      ]}
    >
      {Icon ? <Icon size={14} color={colors[text]} aria-hidden /> : null}
      <AppText variant="caption" color={text} style={styles.text}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    maxWidth: '100%',
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: spacing[1],
    borderRadius: radii.pill,
    borderWidth: 1.5,
  },
  text: { flexShrink: 1 },
});
