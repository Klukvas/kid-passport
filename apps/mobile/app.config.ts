import { brand } from '@kp/config';
import type { ExpoConfig } from 'expo/config';

const { slug, scheme, bundleId } = brand.app;

const config: ExpoConfig = {
  name: brand.name,
  slug,
  version: '1.0.0',
  scheme,
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: bundleId, supportsTablet: true },
  android: { package: bundleId },
  web: { bundler: 'metro', output: 'single' },
  plugins: ['expo-router', ['expo-sqlite', { useSQLCipher: true }], 'expo-secure-store'],
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
};

export default config;
