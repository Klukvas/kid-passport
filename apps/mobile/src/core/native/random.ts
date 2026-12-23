import * as Crypto from 'expo-crypto';

export async function randomHex(bytes: number): Promise<string> {
  const data = await Crypto.getRandomBytesAsync(bytes);
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
