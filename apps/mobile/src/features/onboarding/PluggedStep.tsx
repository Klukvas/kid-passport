import { Redirect } from 'expo-router';
import { useText } from '../../core/i18n/useText';
import { slotsFor } from '../../core/slots/registry';
import { Button } from '../../ui/Button';
import { progress } from './progress';
import { StepScreen, useAdvance } from './Step';

/** A step another feature fills; without one the route leads home. */
export function PluggedStep({ step }: { step: 'vaccinations' | 'invite' }) {
  const { t } = useText();
  const current = progress.use();
  const advance = useAdvance(step);
  const plugged = slotsFor('onboarding').filter((slot) => slot.step === step);
  if (!current || plugged.length === 0) return <Redirect href="/" />;

  return (
    <StepScreen
      step={step}
      title={t(`onboarding:${step}Title`)}
      back
      onLater={() => void advance()}
      footer={<Button label={t('actions.next')} onPress={() => void advance()} />}
    >
      {plugged.map(({ id, Component }) => (
        <Component key={id} familyId={current.familyId} role="PARENT" childId={current.childId} />
      ))}
    </StepScreen>
  );
}
