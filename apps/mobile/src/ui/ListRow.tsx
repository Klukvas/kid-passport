import { Check, ChevronRight, Lock, type LucideIcon } from 'lucide-react-native';
import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText, TITLE_CAP } from './AppText';
import { shadow } from './elevation';
import { Touchable } from './Touchable';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  attention?: boolean;
  /** Explains why the role cannot open this; the row then shows a lock. */
  lockedReason?: string;
  /** Without it the row is informational and not a button. */
  onPress?: () => void;
  trailing?: ReactNode;
  /** Set for a choice in a picker: the row is then a radio button. */
  selected?: boolean;
}

export function ListRow({
  title,
  subtitle,
  icon,
  attention,
  lockedReason,
  onPress,
  trailing,
  selected,
}: ListRowProps) {
  const choice = selected !== undefined;
  const { colors } = useTheme();
  const Icon = lockedReason ? Lock : icon;
  const note = lockedReason ?? subtitle;
  const content = (
    <>
      {Icon ? (
        <View
          style={[
            styles.tile,
            { backgroundColor: attention ? colors.accentSoft : colors.primarySoft },
          ]}
        >
          <Icon
            size={20}
            color={attention ? colors.onAccentSoft : colors.onPrimarySoft}
            aria-hidden
          />
        </View>
      ) : null}
      <View style={styles.text}>
        <AppText variant="bodyStrong" maxFontSizeMultiplier={TITLE_CAP}>
          {title}
        </AppText>
        {note ? (
          <AppText variant="caption" color="inkMuted">
            {note}
          </AppText>
        ) : null}
      </View>
      {trailing}
      {selected ? <Check size={20} color={colors.primary} aria-hidden /> : null}
      {onPress && !lockedReason && !choice ? (
        <ChevronRight size={20} color={colors.inkMuted} aria-hidden />
      ) : null}
    </>
  );

  if (!onPress || lockedReason) return <View style={styles.row}>{content}</View>;
  return (
    <Touchable
      role={choice ? 'radio' : 'button'}
      {...(choice ? { 'aria-checked': selected } : {})}
      aria-label={note ? `${title}, ${note}` : title}
      onPress={onPress}
      style={(pressed) => [styles.row, pressed ? { backgroundColor: colors.surfaceAlt } : null]}
    >
      {content}
    </Touchable>
  );
}

export function ListGroup({
  children,
  choiceLabel,
}: {
  children: ReactNode;
  /** Names the group of radio rows. */
  choiceLabel?: string;
}) {
  const { colors, scheme } = useTheme();
  return (
    <View
      {...(choiceLabel ? { role: 'radiogroup' as const, 'aria-label': choiceLabel } : {})}
      style={[styles.group, { backgroundColor: colors.surface }, shadow(1, scheme)]}
    >
      {Children.toArray(children).map((child, index) => (
        <View
          key={index}
          style={index > 0 ? { borderTopWidth: 1, borderTopColor: colors.line } : null}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: radii.md },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderRadius: radii.md,
  },
  tile: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
});
