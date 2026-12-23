import { brand } from '@kp/config';
import type { ExpoConfig } from 'expo/config';

const bundleId = process.env.APP_BUNDLE_ID || 'com.example.kidpassport';

const config: ExpoConfig = {
  name: brand.name,
  slug: process.env.EXPO_SLUG || 'kid-passport',
  version: '1.0.0',
  scheme: process.env.APP_SCHEME || 'kidpassport',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: bundleId, supportsTablet: true },
  android: { package: bundleId },
  web: { bundler: 'metro', output: 'single' },
  plugins: ['expo-router', ['expo-sqlite', { useSQLCipher: true }], 'expo-secure-store'],
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
};

export default config;
