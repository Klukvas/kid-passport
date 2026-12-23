import { colors as palette } from '@kp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useText } from '../core/i18n/useText';
import { covered, locked } from '../core/lock/useAppLock';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion, radii, spacing, useReducedMotion, useTheme } from '../core/theme';
import { AppText, Heading } from './AppText';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  text?: string;
  /** Actions, stacked. For a destructive choice the danger action comes first. */
  children: ReactNode;
}

export function Sheet({ visible, onClose, title, text, children }: SheetProps) {
  const { colors } = useTheme();
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [offset] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  // A native modal would otherwise stay on top of the lock and the privacy cover. Under the cover
  // it is only hidden from sight: iOS raises it for a permission prompt, and closing the sheet
  // then would lose what the user was doing.
  const isLocked = locked.use();
  const isCovered = covered.use();
  const shown = visible && !isLocked;
  const web = Platform.OS === 'web';

  useEffect(() => {
    if (!shown) return;
    // With reduced motion the sheet only fades, briefly.
    offset.setValue(reduced ? 0 : 240);
    opacity.setValue(reduced ? 0 : 1);
    Animated.timing(reduced ? opacity : offset, {
      toValue: reduced ? 1 : 0,
      duration: reduced ? motion.duration.instant : motion.duration.base,
      useNativeDriver: false,
    }).start();
  }, [shown, reduced, offset, opacity]);

  // Swiping the grabber down closes the sheet.
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dy > 40) onClose();
      },
    }),
  );

  return (
    // The modal traps focus, closes on Escape or hardware back and gives focus back.
    // On the web the modal itself is the dialog and takes the name.
    <Modal
      visible={shown}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
      {...(web ? { 'aria-label': title } : {})}
    >
      <Animated.View
        style={[styles.root, { opacity }, isCovered && styles.covered]}
        aria-hidden={isCovered}
        importantForAccessibility={isCovered ? 'no-hide-descendants' : 'auto'}
      >
        <Pressable
          role="button"
          aria-label={t('actions.close')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.scrim]}
        />
        <Animated.View
          {...(web ? {} : { role: 'dialog' as const, 'aria-modal': true, 'aria-label': title })}
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              paddingBottom: spacing[5] + insets.bottom,
              transform: [{ translateY: offset }],
            },
          ]}
        >
          <View {...pan.panHandlers} style={styles.handle} aria-hidden>
            <View style={[styles.grabber, { backgroundColor: colors.lineStrong }]} />
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            <Heading variant="heading">{title}</Heading>
            {text ? (
              <AppText variant="label" color="inkMuted">
                {text}
              </AppText>
            ) : null}
            {children}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  covered: { opacity: 0 },
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  // The same dark scrim in both themes.
  scrim: { backgroundColor: palette.light.ink, opacity: 0.45 },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: spacing[5],
  },
  handle: { alignItems: 'center', paddingVertical: spacing[3] },
  grabber: { width: 40, height: 5, borderRadius: radii.pill },
  content: { gap: spacing[3] },
});
