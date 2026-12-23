import { type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { Touchable } from './Touchable';

export interface TabItem {
  key: string;
  label: string;
  icon: LucideIcon;
  selected: boolean;
  onPress: () => void;
}

export function TabBar({ items }: { items: readonly TabItem[] }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      role="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          paddingBottom: insets.bottom + spacing[1],
        },
      ]}
    >
      {items.map(({ key, label, icon: Icon, selected, onPress }) => (
        <Touchable
          key={key}
          role="tab"
          aria-label={label}
          aria-selected={selected}
          onPress={onPress}
          style={styles.tab}
        >
          <View style={[styles.pill, selected ? { backgroundColor: colors.primarySoft } : null]}>
            <Icon size={22} color={selected ? colors.onPrimarySoft : colors.inkMuted} aria-hidden />
          </View>
          {/* Capped: four labels must fit side by side on a narrow phone. */}
          <AppText
            variant="caption"
            color={selected ? 'primary' : 'inkMuted'}
            maxFontSizeMultiplier={1.2}
            center
          >
            {label}
          </AppText>
        </Touchable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    gap: spacing[2],
    paddingHorizontal: spacing[1],
    borderTopWidth: 1,
    paddingTop: spacing[2],
  },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', gap: 2 },
  pill: {
    width: 52,
    height: 30,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
