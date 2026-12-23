import { useRouter } from 'expo-router';
import { ChevronLeft, TriangleAlert, WifiOff } from 'lucide-react-native';
import { useCallback, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useText } from '../core/i18n/useText';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { errorMessageKey } from '../core/api/errors';
import { useOnline } from '../core/network/online';
import { useSession } from '../core/session/useSession';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText, Heading } from './AppText';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { RevealContext, type ViewRef } from './reveal';
import { Skeleton } from './Skeleton';

export interface ScreenProps {
  title: string;
  overline?: string;
  /** Shows the back button. */
  back?: boolean;
  headerAction?: ReactNode;
  loading?: boolean;
  /** Replaces the content with the message for this error. */
  error?: unknown;
  onRetry?: () => void;
  /** Pinned under the scrolling content. */
  footer?: ReactNode;
  /** False inside the tab layout, which owns the bottom inset. */
  bottomInset?: boolean;
  large?: boolean;
  /** Centres the content in the free height. */
  centered?: boolean;
  /** Pull to refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
  children?: ReactNode;
}

export function OfflineNotice() {
  const { colors } = useTheme();
  const { t } = useText();
  const online = useOnline();
  // Saved data exists only for someone who is signed in.
  const signedIn = useSession().status === 'signedIn';
  if (online || !signedIn) return null;
  return (
    <View role="status" style={[styles.offline, { backgroundColor: colors.accentSoft }]}>
      <WifiOff size={20} color={colors.onAccentSoft} aria-hidden />
      <AppText variant="label" color="onAccentSoft" style={styles.grow}>
        {t('states.offlineRead')}
      </AppText>
    </View>
  );
}

/** The scaffold of every screen. The title wraps; it is never squeezed into a navigation bar. */
export function Screen({
  title,
  overline,
  back,
  headerAction,
  loading,
  error,
  onRetry,
  footer,
  bottomInset = true,
  large,
  centered = false,
  onRefresh,
  refreshing = false,
  children,
}: ScreenProps) {
  const { colors, stacked } = useTheme();
  const { t } = useText();
  const router = useRouter();
  const edges: Edge[] = bottomInset ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right'];

  const tablet = useWindowDimensions().width >= TABLET;
  // A pinned footer would cover the fields and errors of large text; on a tablet it would drift
  // far from what it belongs to.
  const inline = stacked || tablet;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const column = useRef<ViewRef>(null);

  const reveal = useCallback((view: ViewRef) => {
    if (Platform.OS === 'web') {
      (view as unknown as Element).scrollIntoView?.({ block: 'nearest' });
    } else if (column.current) {
      view.measureLayout?.(column.current, (_x, y) =>
        scroll.current?.scrollTo({ y: Math.max(0, y - spacing[6]) }),
      );
    }
  }, []);

  const bottom = footer ? (
    <View testID="screen-footer" style={inline ? styles.inlineFooter : styles.footer}>
      <View style={styles.footerColumn}>{footer}</View>
    </View>
  ) : null;

  return (
    <SafeAreaView edges={edges} style={[styles.grow, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView
        style={styles.grow}
        {...(Platform.OS === 'ios' ? { behavior: 'padding' as const } : {})}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          {...(onRefresh
            ? {
                refreshControl: (
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={colors.primary}
                  />
                ),
              }
            : {})}
          contentContainerStyle={[styles.scroll, centered ? styles.centered : null]}
        >
          <View
            ref={column}
            style={[
              styles.column,
              centered ? styles.spaced : null,
              tablet && !centered ? styles.tablet : null,
            ]}
          >
            {back ? (
              <View style={styles.back}>
                <IconButton
                  label={t('actions.back')}
                  icon={ChevronLeft}
                  onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                />
              </View>
            ) : null}
            <View style={styles.header}>
              <View style={styles.grow}>
                {overline ? (
                  <AppText variant="meta" color="inkMuted">
                    {overline}
                  </AppText>
                ) : null}
                <Heading variant={large ? 'display' : 'title'}>{title}</Heading>
              </View>
              {headerAction}
            </View>
            <OfflineNotice />
            {error ? (
              <EmptyState
                icon={TriangleAlert}
                title={t('states.loadFailed')}
                text={t(errorMessageKey(error))}
                {...(onRetry ? { action: { label: t('actions.retry'), onPress: onRetry } } : {})}
              />
            ) : loading ? (
              <View style={styles.skeletons} aria-busy aria-label={t('states.loading')}>
                <ActivityIndicator color={colors.primary} />
                <Skeleton height={120} />
                <Skeleton height={60} />
                <Skeleton height={60} />
              </View>
            ) : (
              <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
            )}
          </View>
          {inline ? bottom : null}
        </ScrollView>
        {inline ? null : bottom}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const TABLET = 600;

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  scroll: { flexGrow: 1, paddingHorizontal: spacing[5], paddingBottom: spacing[6] },
  // One column; on a tablet it stays phone-wide in the middle.
  column: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: spacing[4],
    paddingTop: spacing[2],
  },
  back: { marginLeft: -spacing[3], marginBottom: -spacing[2], alignSelf: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  offline: {
    flexDirection: 'row',
    gap: spacing[3],
    padding: spacing[3],
    borderRadius: radii.md,
  },
  skeletons: { gap: spacing[3] },
  centered: { justifyContent: 'center' },
  spaced: { paddingTop: spacing[8] },
  // A fixed distance: centring would move the form whenever an error appears.
  tablet: { paddingTop: spacing[12] },
  inlineFooter: { paddingTop: spacing[4] },
  footer: { paddingHorizontal: spacing[5], paddingBottom: spacing[3] },
  footerColumn: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: spacing[2] },
});
