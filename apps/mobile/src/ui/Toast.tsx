import { Check, TriangleAlert, X } from 'lucide-react-native';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { covered, locked } from '../core/lock/useAppLock';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion, radii, spacing, touch, useReducedMotion, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { shadow } from './elevation';
import { Touchable } from './Touchable';

export interface ToastMessage {
  message: string;
  tone?: 'success' | 'error';
  /** Undo for a success, retry for an error. */
  action?: { label: string; onPress: () => void };
}

const DISMISS_MS = 4000;
const DISMISS_WITH_READER_MS = 10000;

const ToastContext = createContext<(toast: ToastMessage) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function Toast({
  message,
  tone = 'success',
  action,
  onDismiss,
}: ToastMessage & { onDismiss: () => void }) {
  const { colors, scheme } = useTheme();
  const { t } = useText();
  const error = tone === 'error';
  const text = error ? 'onDanger' : 'bg';
  const Icon = error ? TriangleAlert : Check;
  return (
    <View
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      style={[
        styles.toast,
        { backgroundColor: error ? colors.danger : colors.ink },
        shadow(3, scheme),
      ]}
    >
      <View style={styles.body}>
        <Icon size={20} color={colors[text]} aria-hidden />
        <AppText variant="label" color={text} style={styles.message}>
          {message}
        </AppText>
      </View>
      {action ? (
        <Touchable
          role="button"
          aria-label={action.label}
          onPress={() => {
            onDismiss();
            action.onPress();
          }}
          focusColor={colors[text]}
          style={styles.action}
        >
          <AppText variant="bodyStrong" color={text}>
            {action.label}
          </AppText>
        </Touchable>
      ) : null}
      {error ? (
        <Touchable
          role="button"
          aria-label={t('actions.close')}
          onPress={onDismiss}
          focusColor={colors[text]}
          style={styles.action}
        >
          <X size={20} color={colors[text]} aria-hidden />
        </Touchable>
      ) : null}
    </View>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const reduced = useReducedMotion();
  const isLocked = locked.use();
  const isCovered = covered.use();
  // What a toast says is as private as the screen; its time runs only while it can be read.
  const hidden = isLocked || isCovered;

  useEffect(() => {
    if (!toast || hidden) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    opacity.setValue(0);
    Animated.timing(opacity, {
      toValue: 1,
      duration: reduced ? motion.duration.instant : motion.duration.base,
      useNativeDriver: false,
    }).start();
    if (toast.tone !== 'error') {
      void AccessibilityInfo.isScreenReaderEnabled().then((reader) => {
        if (cancelled) return;
        timer = setTimeout(() => setToast(null), reader ? DISMISS_WITH_READER_MS : DISMISS_MS);
      });
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [toast, hidden, opacity, reduced]);

  return (
    <ToastContext.Provider value={setToast}>
      {children}
      {toast && !hidden ? (
        // Above the tab bar.
        <Animated.View style={[styles.host, { bottom: insets.bottom + 80, opacity }]}>
          <Toast {...toast} onDismiss={() => setToast(null)} />
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing[5],
    right: spacing[5],
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  toast: {
    width: '100%',
    maxWidth: 520,
    minHeight: 52,
    // A long message keeps its width and the actions move to the next line.
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    columnGap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[1],
    borderRadius: radii.md,
  },
  body: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 220,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingVertical: spacing[2],
  },
  message: { flex: 1 },
  action: {
    minHeight: touch.minTarget,
    minWidth: touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
