import { Platform } from 'react-native';

// On the web build the API is reached through the same origin; the API does not allow CORS.
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' ? '' : 'http://localhost:3001');

/** Dev builds and end-to-end exports only; Metro drops the gallery from production bundles. */
export const GALLERY_ENABLED = __DEV__ || process.env.EXPO_PUBLIC_GALLERY === '1';
