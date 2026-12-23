import { Stack } from 'expo-router';

/** Signed-in routes without a tab. A file added here is a protected top-level address. */
export default function AppLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
