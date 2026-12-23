const FAMILIES: Record<number, string> = {
  400: 'Onest_400Regular',
  500: 'Onest_500Medium',
  600: 'Onest_600SemiBold',
  700: 'Onest_700Bold',
  800: 'Onest_800ExtraBold',
};

export const fontFamily = (weight: number): string => FAMILIES[weight] ?? 'Onest_400Regular';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro resolves assets through require. */
export const fontAssets = {
  Onest_400Regular: require('../../assets/fonts/Onest_400Regular.ttf') as number,
  Onest_500Medium: require('../../assets/fonts/Onest_500Medium.ttf') as number,
  Onest_600SemiBold: require('../../assets/fonts/Onest_600SemiBold.ttf') as number,
  Onest_700Bold: require('../../assets/fonts/Onest_700Bold.ttf') as number,
  Onest_800ExtraBold: require('../../assets/fonts/Onest_800ExtraBold.ttf') as number,
};
