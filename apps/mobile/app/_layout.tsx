import '../src/core/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react-native';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import { useText } from '../src/core/i18n/useText';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadLanguage } from '../src/core/i18n';
import { loadLock, locked as appLocked, useAppLock } from '../src/core/lock/useAppLock';
import { initMonitoring } from '../src/core/monitoring/sentry';
import { watchNetwork } from '../src/core/network/online';
import { bootstrap, familyCache, queryClient } from '../src/core/services';
import { useSession } from '../src/core/session/useSession';
import { loadTheme, spacing, textScaleOverride, useTheme } from '../src/core/theme';
import { registerSessionHook } from '../src/core/session/hooks';
import { slotsFor } from '../src/core/slots/registry';
import { EmptyState } from '../src/ui/EmptyState';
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
      lock: () => appLocked.set(true),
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
    for (const { id, hook } of slotsFor('session')) registerSessionHook(id, hook);
    await bootstrap();
  })();
  return started;
}

// Home, not the first folder by name, is where "/" leads and what lies under a deep link.
export const unstable_settings = { initialRouteName: '(tabs)' };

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
  const { t, i18n } = useText();
  const { status } = useSession();
  const signedIn = status === 'signedIn';
  const { covered, locked } = useAppLock();
  const hidden = signedIn && locked;

  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  if (status === 'unavailable') {
    return (
      <View style={[styles.center, styles.padded, { backgroundColor: colors.bg }]}>
        <EmptyState
          icon={TriangleAlert}
          title={t('states.loadFailed')}
          action={{ label: t('actions.retry'), onPress: () => void bootstrap() }}
        />
      </View>
    );
  }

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
            {/* New top-level routes go into this folder and need no line here. */}
            <Stack.Screen name="(app)" />
            <Stack.Screen name="(onboarding)" />
            <Stack.Screen name="child" />
            <Stack.Screen name="members" />
            <Stack.Screen name="settings" />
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
  padded: { alignItems: 'stretch', padding: spacing[5] },
});
