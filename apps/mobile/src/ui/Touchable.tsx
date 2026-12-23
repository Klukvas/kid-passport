import { useState, type ReactNode, type Ref } from 'react';
import {
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion, useTheme } from '../core/theme';
import { type ViewRef } from './reveal';

export interface TouchableProps extends Omit<PressableProps, 'style' | 'children'> {
  children: ReactNode | ((pressed: boolean) => ReactNode);
  ref?: Ref<ViewRef>;
  /** For a control on a fill the usual ring would not show on. */
  focusColor?: string;
  style?: StyleProp<ViewStyle> | ((pressed: boolean) => StyleProp<ViewStyle>);
}

/** Keyboard focus only on the web: a mouse click must not leave a ring behind. */
function isFocusVisible(target: unknown): boolean {
  if (Platform.OS !== 'web') return true;
  return (
    (target as { matches?: (selector: string) => boolean }).matches?.(':focus-visible') === true
  );
}

/** Every pressable control: visible focus ring, press feedback, no scaling with reduced motion. */
export function Touchable({
  children,
  style,
  focusColor,
  onFocus,
  onBlur,
  ...props
}: TouchableProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...props}
      onFocus={(event) => {
        setFocused(isFocusVisible(event.target));
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={({ pressed }) => [
        typeof style === 'function' ? style(pressed) : style,
        pressed && !props.disabled
          ? { opacity: 0.85, transform: reduced ? [] : [{ scale: 0.98 }] }
          : null,
        focused
          ? {
              outlineWidth: 3,
              outlineStyle: 'solid',
              outlineColor: focusColor ?? colors.focus,
              outlineOffset: 2,
            }
          : null,
      ]}
    >
      {({ pressed }) => (typeof children === 'function' ? children(pressed) : children)}
    </Pressable>
  );
}
