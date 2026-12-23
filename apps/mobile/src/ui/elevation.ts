import { elevation, type ColorScheme } from '@kp/shared';
import { type ViewStyle } from 'react-native';

/** In the dark theme surfaces are told apart by colour, not by shadow. */
export function shadow(level: 1 | 2 | 3, scheme: ColorScheme): ViewStyle {
  return scheme === 'dark' ? {} : { boxShadow: elevation[level].shadow };
}
