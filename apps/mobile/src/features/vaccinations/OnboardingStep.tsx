import { type CalendarItem } from '@kp/shared';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { useSubmit } from '../child/forms';
import { useChild } from '../child/data';
import { FormError, Gate, Note } from '../child/ui';
import { progress, type Progress } from '../onboarding/progress';
import { StepScreen, useAdvance } from '../onboarding/Step';
import { CalendarChoice, type Choice } from './CalendarChoice';
import { fetchVaccinations, setCalendar } from './data';
import { reviewable } from './model';
import { ReviewList, useReview } from './Review';
import { suggestedCountry } from '../child/childFields';

export function VaccinationsStep() {
  const current = progress.use();
  return current ? <Step current={current} /> : <Redirect href="/" />;
}

function Step({ current }: { current: Progress }) {
  const { familyId, childId } = current;
  const { query, child } = useChild(familyId, childId);
  const { t } = useText();
  const advance = useAdvance('vaccinations');
  // Set once the parent says everything is done: the step then shows what that covers.
  const [items, setItems] = useState<CalendarItem[] | null>(null);

  if (items) {
    return (
      <Marking familyId={familyId} childId={childId} items={items} onBack={() => setItems(null)} />
    );
  }
  if (!child) {
    return (
      <StepScreen
        step="vaccinations"
        title={t('onboarding:vaccinationsTitle')}
        back
        onLater={() => void advance()}
        footer={null}
      >
        <Gate queries={[query]}>{() => <Note>{t('errors:NOT_FOUND')}</Note>}</Gate>
      </StepScreen>
    );
  }
  const detail = 'calendarCountry' in child ? child : null;
  return (
    <Choose
      familyId={familyId}
      childId={childId}
      stored={{
        country: detail?.calendarCountry ?? null,
        variant: detail?.calendarVariant ?? null,
      }}
      onReview={setItems}
    />
  );
}

function Choose({
  familyId,
  childId,
  stored,
  onReview,
}: {
  familyId: string;
  childId: string;
  stored: { country: Choice['country'] | null; variant: Choice['variant'] };
  onReview: (items: CalendarItem[]) => void;
}) {
  const { t } = useText();
  const advance = useAdvance('vaccinations');
  const [choice, setChoice] = useState<Choice>({
    country: stored.country ?? suggestedCountry(),
    variant: stored.variant,
  });
  const [nothing, setNothing] = useState(false);
  const save = useSubmit(
    async ({ mark }: { mark: boolean }) => {
      // The child got a country when it was added: only a change is written.
      if (choice.country !== stored.country || choice.variant !== stored.variant) {
        await setCalendar(familyId, childId, choice);
      }
      return mark ? (await fetchVaccinations(familyId, childId)).items : null;
    },
    (items) => {
      if (!items) void advance();
      else if (reviewable(items).length > 0) onReview(items);
      else setNothing(true);
    },
  );
  return (
    <StepScreen
      step="vaccinations"
      title={t('onboarding:vaccinationsTitle')}
      back
      footer={
        <>
          {nothing ? null : (
            <Button
              label={t('vaccinations:onboarding.allDone')}
              disabled={save.pending}
              onPress={() => save.submit({ mark: true })}
            />
          )}
          <Button
            label={nothing ? t('actions.next') : t('vaccinations:onboarding.later')}
            variant={nothing ? 'primary' : 'secondary'}
            loading={save.pending}
            loadingLabel={t('states.saving')}
            onPress={() => save.submit({ mark: false })}
          />
          {save.error ? (
            // A calendar that cannot be saved now must not hold up the rest.
            <Button label={t('actions.later')} variant="ghost" onPress={() => void advance()} />
          ) : null}
        </>
      }
    >
      <Note>{t('vaccinations:onboarding.hint')}</Note>
      <FormError message={save.error ? t(errorMessageKey(save.error)) : null} />
      {nothing ? <Note>{t('vaccinations:onboarding.nothingYet')}</Note> : null}
      <CalendarChoice value={choice} onChange={setChoice} />
    </StepScreen>
  );
}

function Marking({
  familyId,
  childId,
  items,
  onBack,
}: {
  familyId: string;
  childId: string;
  items: CalendarItem[];
  onBack: () => void;
}) {
  const { t } = useText();
  const advance = useAdvance('vaccinations');
  const review = useReview({ familyId, childId, items, onDone: () => void advance() });
  return (
    <StepScreen
      step="vaccinations"
      title={t('vaccinations:reviewTitle')}
      footer={
        <>
          <Button
            label={t('vaccinations:confirm', { count: review.count })}
            disabled={!review.ready || review.count === 0}
            loading={review.pending}
            loadingLabel={t('states.saving')}
            onPress={review.confirm}
          />
          <Button label={t('actions.back')} variant="ghost" onPress={onBack} />
        </>
      }
      onLater={() => void advance()}
    >
      <ReviewList review={review} />
    </StepScreen>
  );
}
