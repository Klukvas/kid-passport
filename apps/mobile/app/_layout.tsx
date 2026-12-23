import '../src/core/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import { useText } from '../src/core/i18n/useText';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadLanguage } from '../src/core/i18n';
import { loadLock, useAppLock } from '../src/core/lock/useAppLock';
import { initMonitoring } from '../src/core/monitoring/sentry';
import { watchNetwork } from '../src/core/network/online';
import { bootstrap, familyCache, queryClient } from '../src/core/services';
import { useSession } from '../src/core/session/useSession';
import { loadTheme, textScaleOverride, useTheme } from '../src/core/theme';
import { fontAssets } from '../src/ui/fonts';
import { LockScreen, PrivacyCover } from '../src/ui/LockScreen';
import { ToastProvider } from '../src/ui/Toast';

/** `?textScale=2` on test builds of the web app, which has no system font size. */
function applyTestParameters(): void {
  if (Platform.OS !== 'web') return;
  const scale = Number(new URLSearchParams(window.location.search).get('textScale'));
  if (scale >= 1 && scale <= 2) textScaleOverride.set(scale);
}

/** Lets end-to-end runs of the web build see what is cached; the screens do not show it. */
function exposeTestProbe(): void {
  if (Platform.OS !== 'web') return;
  Object.assign(window, {
    kpTest: {
      cachedFamilies: () => Object.keys(familyCache.families()),
      cachedQueries: () => queryClient.getQueryCache().getAll().length,
    },
  });
}

if (__DEV__ || process.env.EXPO_PUBLIC_GALLERY === '1') {
  applyTestParameters();
  exposeTestProbe();
}

let started: Promise<unknown> | null = null;

function start(): Promise<unknown> {
  started ??= (async () => {
    initMonitoring();
    watchNetwork();
    // A broken preference must not keep anyone out of the app.
    await Promise.allSettled([loadLanguage(), loadTheme(), loadLock()]);
    await bootstrap();
  })();
  return started;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [ready, setReady] = useState(false);
  const { colors, scheme } = useTheme();

  useEffect(() => {
    void start().finally(() => setReady(true));
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void familyCache.sweep();
    });
    // A nanny's access may end while the app stays open.
    const timer = setInterval(() => void familyCache.sweep(), 60 * 1000);
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, []);

  if (!ready || (!fontsLoaded && !fontError)) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <App />
        </ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function App() {
  const { colors } = useTheme();
  const { i18n } = useText();
  const signedIn = useSession().status === 'signedIn';
  const { covered, locked } = useAppLock();
  const hidden = signedIn && locked;

  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <View
        style={styles.fill}
        aria-hidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="(onboarding)" />
            <Stack.Screen name="child" />
            <Stack.Screen name="members" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="audit" />
            <Stack.Screen name="ownership" />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Screen name="invite/[token]" />
          <Stack.Screen name="gallery" />
        </Stack>
      </View>
      {hidden ? <LockScreen /> : null}
      {signedIn && covered ? <PrivacyCover /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
