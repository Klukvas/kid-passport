import { Linking, Platform } from 'react-native';

export const callUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

export function mapUrl(address: string, platform: string = Platform.OS): string {
  const query = encodeURIComponent(address);
  if (platform === 'ios') return `https://maps.apple.com/?q=${query}`;
  if (platform === 'android') return `geo:0,0?q=${query}`;
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/** False when the device has nothing that opens it, such as a tablet asked to call. */
export const openUrl = (url: string): Promise<boolean> =>
  Linking.openURL(url).then(
    () => true,
    () => false,
  );
