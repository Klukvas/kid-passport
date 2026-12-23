import { type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { radii, spacing, touch, useTheme, textScaleOverride } from '../core/theme';
import { AppText, textStyle } from './AppText';
import { useReveal } from './reveal';

export interface TextFieldProps extends Omit<TextInputProps, 'editable'> {
  label: string;
  /** Already translated. */
  error?: string | null;
  hint?: string;
  disabled?: boolean;
  trailingIcon?: LucideIcon;
}

export function TextField({
  label,
  error,
  hint,
  disabled = false,
  trailingIcon: Icon,
  style,
  onFocus,
  onBlur,
  ...props
}: TextFieldProps) {
  const { colors } = useTheme();
  const override = textScaleOverride.use();
  const [focused, setFocused] = useState(false);
  const field = useReveal(error);

  useEffect(() => {
    // Android and web announce the live region below; iOS has none.
    if (error && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const border = error ? colors.danger : focused ? colors.primary : colors.lineStrong;
  const borderWidth = error || focused ? 2 : 1.5;
  // A line height on the input would clip descenders on iOS.
  const inputText = { ...textStyle('body', override), lineHeight: undefined };

  return (
    <View ref={field} style={styles.field}>
      <AppText variant="label" aria-hidden>
        {label}
      </AppText>
      <View
        style={[
          styles.box,
          {
            borderColor: border,
            borderWidth,
            // The padding absorbs the thicker border so the text does not move.
            paddingHorizontal: spacing[4] - borderWidth,
            backgroundColor: disabled ? colors.surfaceAlt : colors.surface,
            borderStyle: disabled ? 'dashed' : 'solid',
          },
        ]}
      >
        <TextInput
          {...props}
          aria-label={label}
          aria-disabled={disabled}
          aria-invalid={Boolean(error)}
          editable={!disabled}
          placeholderTextColor={colors.inkMuted}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            props.multiline ? styles.multiline : null,
            inputText,
            { color: disabled ? colors.inkMuted : colors.ink },
            style,
          ]}
        />
        {Icon ? <Icon size={20} color={colors.inkMuted} aria-hidden /> : null}
      </View>
      {hint && !error ? (
        <AppText variant="caption" color="inkMuted">
          {hint}
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" color="danger" role="alert" aria-live="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[2] },
  box: {
    minHeight: touch.control,
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  // The box draws focus, so the browser outline is off.
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.minTarget,
    paddingVertical: spacing[2],
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as 'solid' } : null),
  },
  // Grows with what is written, at any text size; native inputs do so by themselves.
  multiline: Platform.OS === 'web' ? ({ fieldSizing: 'content' } as object) : {},
});
