import { colors as palette } from '@kp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useText } from '../core/i18n/useText';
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

  useEffect(() => {
    if (!visible) return;
    offset.setValue(reduced ? 0 : 240);
    Animated.timing(offset, {
      toValue: 0,
      duration: reduced ? motion.duration.instant : motion.duration.base,
      useNativeDriver: false,
    }).start();
  }, [visible, reduced, offset]);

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
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          role="button"
          aria-label={t('actions.close')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.scrim]}
        />
        <Animated.View
          role="dialog"
          aria-modal
          aria-label={title}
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
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
