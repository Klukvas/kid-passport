import { StyleSheet, View } from 'react-native';
import { formatDate } from '../core/i18n/format';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { shadow } from './elevation';
import { Touchable } from './Touchable';

export interface TicketProps {
  /** `YYYY-MM-DD`. */
  date: string;
  title: string;
  subtitle?: string;
  onPress?: () => void;
}

export function Ticket({ date, title, subtitle, onPress }: TicketProps) {
  const { colors, scheme } = useTheme();
  const label = [formatDate(date), title, subtitle].filter(Boolean).join(', ');
  const style = [styles.ticket, { backgroundColor: colors.surface }, shadow(1, scheme)];
  const content = (
    <>
      <View style={[styles.date, { borderColor: colors.lineStrong }]}>
        <AppText variant="title" color="primary" maxFontSizeMultiplier={1.4}>
          {formatDate(date, { day: 'numeric' })}
        </AppText>
        <AppText variant="caption" color="primary" maxFontSizeMultiplier={1.4}>
          {formatDate(date, { month: 'short' })}
        </AppText>
      </View>
      <View style={styles.text}>
        <AppText variant="bodyStrong">{title}</AppText>
        {subtitle ? (
          <AppText variant="caption" color="inkMuted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </>
  );
  return onPress ? (
    <Touchable role="button" aria-label={label} onPress={onPress} style={style}>
      {content}
    </Touchable>
  ) : (
    <View accessible aria-label={label} style={style}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  ticket: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderRadius: radii.md,
    paddingVertical: spacing[3],
    paddingRight: spacing[4],
  },
  date: {
    minWidth: 62,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
    borderRightWidth: 2,
    borderStyle: 'dashed',
  },
  text: { flex: 1, minWidth: 0 },
});
