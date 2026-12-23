import { Stack } from 'expo-router';

/** A deep link or a closed guard starts here, so that "back" always has somewhere to go. */
export const unstable_settings = { initialRouteName: 'welcome' };

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* The first screen is where signed-out visitors are sent. */}
      <Stack.Screen name="welcome" />
      <Stack.Screen name="email" />
      <Stack.Screen name="code" />
    </Stack>
  );
}
