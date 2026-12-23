import { useRouter } from 'expo-router';
import { ChevronLeft, TriangleAlert, WifiOff } from 'lucide-react-native';
import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useText } from '../core/i18n/useText';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { errorMessageKey } from '../core/api/errors';
import { useOnline } from '../core/network/online';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText, Heading } from './AppText';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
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
  children?: ReactNode;
}

export function OfflineNotice() {
  const { colors } = useTheme();
  const { t } = useText();
  if (useOnline()) return null;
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
  children,
}: ScreenProps) {
  const { colors } = useTheme();
  const { t } = useText();
  const router = useRouter();
  const edges: Edge[] = bottomInset ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right'];

  return (
    <SafeAreaView edges={edges} style={[styles.grow, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView
        style={styles.grow}
        {...(Platform.OS === 'ios' ? { behavior: 'padding' as const } : {})}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
          <View style={styles.column}>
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
              children
            )}
          </View>
        </ScrollView>
        {footer ? (
          <View style={styles.footer}>
            <View style={styles.footerColumn}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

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
  footer: { paddingHorizontal: spacing[5], paddingBottom: spacing[3] },
  footerColumn: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: spacing[2] },
});
