import { StyleSheet, View } from 'react-native';
import { radii, spacing, touch, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { Touchable } from './Touchable';

export interface SegmentedProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** Segments wrap onto more lines when labels or the system font are large. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<T>) {
  const { colors, stacked } = useTheme();
  return (
    <View style={styles.field}>
      <AppText variant="label" aria-hidden>
        {label}
      </AppText>
      <View
        role="radiogroup"
        aria-label={label}
        style={[
          styles.group,
          { backgroundColor: colors.surface, borderColor: colors.lineStrong },
          stacked ? styles.column : null,
        ]}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Touchable
              key={option.value}
              role="radio"
              aria-label={option.label}
              aria-checked={selected}
              onPress={() => onChange(option.value)}
              style={[
                styles.segment,
                stacked ? null : styles.grow,
                selected ? { backgroundColor: colors.primary } : null,
              ]}
            >
              <AppText variant="label" color={selected ? 'onPrimary' : 'ink'} center>
                {option.label}
              </AppText>
            </Touchable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[2] },
  group: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
    padding: spacing[1],
    borderWidth: 1.5,
    borderRadius: radii.md,
  },
  column: { flexDirection: 'column', flexWrap: 'nowrap' },
  grow: { flexGrow: 1 },
  segment: {
    minHeight: touch.minTarget,
    borderRadius: radii.sm,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    justifyContent: 'center',
  },
});
