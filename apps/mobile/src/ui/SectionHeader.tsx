import { StyleSheet, View } from 'react-native';
import { spacing, touch } from '../core/theme';
import { AppText, Heading } from './AppText';
import { Touchable } from './Touchable';

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.row}>
      <Heading variant="heading" style={styles.title}>
        {title}
      </Heading>
      {action ? (
        <Touchable
          role="link"
          aria-label={action.label}
          onPress={action.onPress}
          style={styles.link}
        >
          <AppText variant="label" color="primary" style={styles.underline}>
            {action.label}
          </AppText>
        </Touchable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing[3],
  },
  title: { flexShrink: 1 },
  link: { minHeight: touch.minTarget, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
});
