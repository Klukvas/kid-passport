// Values of design direction 1; design/tokens/direction-1.json is the reference and a test compares them.

export const colors = {
  light: {
    bg: '#E9EDE7',
    surface: '#FCFDFB',
    surfaceAlt: '#F1F4EF',
    ink: '#13302F',
    inkMuted: '#4C6362',
    line: '#D5DCD3',
    lineStrong: '#728581',
    primary: '#1D5A57',
    onPrimary: '#FFFFFF',
    primarySoft: '#D9E9E4',
    onPrimarySoft: '#123F3D',
    accent: '#F2B13D',
    onAccent: '#2A1C00',
    accentSoft: '#FBEBC8',
    onAccentSoft: '#5C3F00',
    danger: '#A32C25',
    onDanger: '#FFFFFF',
    dangerSoft: '#F8E0DD',
    success: '#24663F',
    successSoft: '#DDEFE1',
    stamp: '#9C2F5B',
    stampSoft: '#F6E3EA',
    focus: '#1D5A57',
  },
  dark: {
    bg: '#0D1A1B',
    surface: '#152526',
    surfaceAlt: '#1C3031',
    ink: '#EAF1EC',
    inkMuted: '#A9BEBA',
    line: '#2B4241',
    lineStrong: '#6A8582',
    primary: '#7FCBC0',
    onPrimary: '#06211F',
    primarySoft: '#1E403D',
    onPrimarySoft: '#CDEFE8',
    accent: '#F2B94E',
    onAccent: '#241800',
    accentSoft: '#3D3013',
    onAccentSoft: '#FBDF9E',
    danger: '#FF9B90',
    onDanger: '#3A0703',
    dangerSoft: '#45201D',
    success: '#8FD3A6',
    successSoft: '#17382A',
    stamp: '#F092B5',
    stampSoft: '#3E1F2D',
    focus: '#7FCBC0',
  },
} as const;

export const fonts = {
  display: 'Onest',
  body: 'Onest',
  meta: 'Onest',
} as const;

export const typography = {
  display: {
    family: 'Onest',
    size: 32,
    lineHeight: 38,
    weight: 800,
    letterSpacing: -0.5,
  },
  title: {
    family: 'Onest',
    size: 24,
    lineHeight: 30,
    weight: 700,
    letterSpacing: -0.3,
  },
  heading: {
    family: 'Onest',
    size: 19,
    lineHeight: 25,
    weight: 700,
    letterSpacing: -0.1,
  },
  body: {
    family: 'Onest',
    size: 16,
    lineHeight: 23,
    weight: 400,
    letterSpacing: 0,
  },
  bodyStrong: {
    family: 'Onest',
    size: 16,
    lineHeight: 23,
    weight: 600,
    letterSpacing: 0,
  },
  label: {
    family: 'Onest',
    size: 14,
    lineHeight: 19,
    weight: 600,
    letterSpacing: 0,
  },
  caption: {
    family: 'Onest',
    size: 13,
    lineHeight: 18,
    weight: 500,
    letterSpacing: 0,
  },
  meta: {
    family: 'Onest',
    size: 11,
    lineHeight: 14,
    weight: 700,
    letterSpacing: 1.2,
  },
} as const;

export const radii = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

export const elevation = {
  0: {
    shadow: 'none',
    androidElevation: 0,
  },
  1: {
    shadow: '0 1px 2px rgba(13,48,47,0.08)',
    androidElevation: 1,
  },
  2: {
    shadow: '0 6px 18px rgba(13,48,47,0.12)',
    androidElevation: 4,
  },
  3: {
    shadow: '0 16px 40px rgba(13,48,47,0.18)',
    androidElevation: 8,
  },
} as const;

export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const touch = {
  minTarget: 44,
  control: 52,
} as const;

export const motion = {
  duration: {
    instant: 100,
    fast: 160,
    base: 240,
    slow: 360,
  },
  easing: {
    standard: 'cubic-bezier(0.2, 0, 0, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
    enter: 'cubic-bezier(0, 0, 0, 1)',
  },
  reducedMotion:
    'replace translate and scale with 100ms opacity fades; no parallax, no stamp bounce',
} as const;

export type ColorScheme = keyof typeof colors;
export type ColorRole = keyof typeof colors.light;
export type TextVariant = keyof typeof typography;
export type Palette = Record<ColorRole, string>;

export const palettes: Record<ColorScheme, Palette> = colors;
