import { colors, radii, spacing, touch } from '@kp/shared';

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const variables = (values: Record<string, string | number>, prefix = '', unit = '') =>
  Object.entries(values)
    .map(([name, value]) => `--${prefix}${kebab(name)}:${value}${unit}`)
    .join(';');

/** The shared tokens as CSS variables, light and dark. */
export const themeCss = [
  `:root{color-scheme:light dark;${variables(colors.light)};`,
  `${variables(radii, 'radius-', 'px')};${variables(spacing, 'space-', 'px')};`,
  `--control:${touch.control}px;--target:${touch.minTarget}px}`,
  `@media (prefers-color-scheme:dark){:root{${variables(colors.dark)}}}`,
].join('');
