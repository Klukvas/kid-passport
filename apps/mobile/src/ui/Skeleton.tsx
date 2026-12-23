import { View, type DimensionValue } from 'react-native';
import { radii, useTheme } from '../core/theme';

/** A static block: it stands for loading content without moving. */
export function Skeleton({ height, width = '100%' }: { height: number; width?: DimensionValue }) {
  const { colors } = useTheme();
  return (
    <View
      aria-hidden
      style={{ height, width, borderRadius: radii.md, backgroundColor: colors.line }}
    />
  );
}
