import { useRouter } from 'expo-router';
import { useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { radii, spacing, useTheme } from '../../core/theme';
import { type OnboardingStep } from '../../core/slots/types';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { clearProgress, onboardingSteps, progress, saveProgress, stepAfter } from './progress';

/** Saves where to resume, then opens the next step; after the last one, home. */
export function useAdvance(step: OnboardingStep) {
  const router = useRouter();
  // A second tap must not open the next step twice.
  const busy = useRef(false);
  return async () => {
    if (busy.current) return;
    busy.current = true;
    // Released for when the person comes back to this step.
    setTimeout(() => (busy.current = false), 1000);
    const current = progress.get();
    const next = stepAfter(step);
    if (current && next && next !== 'child') {
      await saveProgress({ ...current, step: next }).catch(() => undefined);
      router.push(`/(onboarding)/${next}`);
      return;
    }
    await clearProgress().catch(() => undefined);
    router.dismissTo('/');
  };
}

function Progress({ step }: { step: OnboardingStep }) {
  const { colors } = useTheme();
  const steps = onboardingSteps();
  return (
    <View aria-hidden style={styles.bars}>
      {steps.map((name, index) => (
        <View
          key={name}
          style={[
            styles.bar,
            { backgroundColor: index <= steps.indexOf(step) ? colors.primary : colors.line },
          ]}
        />
      ))}
    </View>
  );
}

export function StepScreen({
  step,
  title,
  back,
  footer,
  onLater,
  children,
}: {
  step: OnboardingStep;
  title: string;
  back?: boolean;
  footer: ReactNode;
  onLater?: () => void;
  children: ReactNode;
}) {
  const { t } = useText();
  const steps = onboardingSteps();
  return (
    <Screen
      title={title}
      overline={t('onboarding:step', { current: steps.indexOf(step) + 1, total: steps.length })}
      {...(back ? { back } : {})}
      footer={
        <>
          {footer}
          {onLater ? <Button label={t('actions.later')} variant="ghost" onPress={onLater} /> : null}
        </>
      }
    >
      <Progress step={step} />
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: spacing[2] },
  bar: { flex: 1, height: 6, borderRadius: radii.pill },
});
