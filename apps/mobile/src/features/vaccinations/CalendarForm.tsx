import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { useSubmit } from '../child/forms';
import { suggestedCountry } from '../child/childFields';
import { FormError, Note } from '../child/ui';
import { errorMessageKey } from '../../core/api/errors';
import { CalendarChoice, type Choice } from './CalendarChoice';
import { setCalendar } from './data';

export function CalendarChoiceForm({
  familyId,
  childId,
  current,
  onSaved,
}: {
  familyId: string;
  childId: string;
  current: Choice | null;
  onSaved?: () => void;
}) {
  const { t } = useText();
  const [choice, setChoice] = useState<Choice>(
    current ?? { country: suggestedCountry(), variant: null },
  );
  const save = useSubmit(
    () => setCalendar(familyId, childId, choice),
    () => onSaved?.(),
  );
  return (
    <>
      <Note>{t('vaccinations:chooseText')}</Note>
      <CalendarChoice value={choice} onChange={setChoice} />
      <FormError message={save.error ? t(errorMessageKey(save.error)) : null} />
      <Button
        label={current ? t('actions.save') : t('vaccinations:show')}
        loading={save.pending}
        loadingLabel={t('states.saving')}
        onPress={() => save.submit()}
      />
    </>
  );
}
