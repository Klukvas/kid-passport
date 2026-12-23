import { typography, type ColorRole, type TextVariant } from '@kp/shared';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { textScaleOverride, useTheme } from '../core/theme';
import { fontFamily } from './fonts';

/** Headline roles stop growing before long words would break in the middle on a narrow phone. */
export const TITLE_CAP = 1.6;
const CAPS: Partial<Record<TextVariant, number>> = { display: 1.4, title: TITLE_CAP, meta: 1.6 };

/** Text style of a role; the override is set only on the web test build. */
export function textStyle(variant: TextVariant, override: number | null, cap?: number): TextStyle {
  const { size, lineHeight, weight, letterSpacing } = typography[variant];
  const scale = override === null ? 1 : Math.min(override, cap ?? CAPS[variant] ?? override);
  return {
    fontFamily: fontFamily(weight),
    fontSize: size * scale,
    lineHeight: lineHeight * scale,
    letterSpacing,
    ...(variant === 'meta' ? { textTransform: 'uppercase' as const } : {}),
  };
}

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: ColorRole;
  center?: boolean;
}

export function AppText({
  variant = 'body',
  color = 'ink',
  center,
  style,
  maxFontSizeMultiplier,
  ...props
}: AppTextProps) {
  const { colors } = useTheme();
  const override = textScaleOverride.use();
  const cap = maxFontSizeMultiplier ?? CAPS[variant];
  return (
    <Text
      {...props}
      maxFontSizeMultiplier={cap}
      style={[
        textStyle(variant, override, cap ?? undefined),
        { color: colors[color] },
        center ? { textAlign: 'center' } : null,
        style,
      ]}
    />
  );
}

export function Heading({
  variant = 'title',
  level = variant === 'heading' ? 2 : 1,
  ...props
}: AppTextProps & { level?: 1 | 2 | 3 }) {
  // The web renders the level as h1 to h3; the native types do not know the attribute.
  const rank = { 'aria-level': level } as object;
  return <AppText role="heading" variant={variant} {...rank} {...props} />;
}
