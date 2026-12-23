import { type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText, Heading } from './AppText';
import { Button } from './Button';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: { label: string; onPress: () => void };
}

export function EmptyState({ icon: Icon, title, text, action }: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.frame, { borderColor: colors.lineStrong, backgroundColor: colors.surface }]}
    >
      <Icon size={36} color={colors.primary} aria-hidden />
      <Heading variant="heading" center>
        {title}
      </Heading>
      {text ? (
        <AppText variant="label" color="inkMuted" center>
          {text}
        </AppText>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: radii.lg,
    padding: spacing[6],
    alignItems: 'center',
    gap: spacing[3],
  },
});
