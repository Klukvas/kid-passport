import { type LucideIcon } from 'lucide-react-native';
import { radii, touch, useTheme } from '../core/theme';
import { Touchable } from './Touchable';

export function IconButton({
  label,
  icon: Icon,
  onPress,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Touchable
      role="button"
      aria-label={label}
      onPress={onPress}
      style={{
        width: touch.minTarget,
        height: touch.minTarget,
        borderRadius: radii.pill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={22} color={colors.ink} aria-hidden />
    </Touchable>
  );
}
