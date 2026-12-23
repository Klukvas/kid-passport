import * as Brightness from 'expo-brightness';

/** Raises screen brightness for a QR code; returns the function that restores it. */
export async function raiseBrightness(): Promise<() => Promise<void>> {
  const before = await Brightness.getBrightnessAsync();
  await Brightness.setBrightnessAsync(1);
  return () => Brightness.setBrightnessAsync(before);
}
