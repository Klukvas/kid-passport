import { bloodGroupSchema, createAllergySchema, type BloodGroup } from '@kp/shared';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { queryClient } from '../../core/services';
import { Button } from '../../ui/Button';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { useFieldErrors, useSubmit } from '../child/forms';
import { bloodGroupLabel } from '../child/format';
import { FormError, Note, SelectField } from '../child/ui';
import { consentsKey, useConsentGate } from '../health/consent';
import { useAllergies } from '../health/data';
import { RecordFields } from '../health/RecordScreen';
import { RECORD_FIELDS, saveRecord } from '../health/records';
import { progress, type Progress } from './progress';
import { StepScreen, useAdvance } from './Step';

const NONE = 'NONE';
const EMPTY = { allergen: '', reaction: '', action: '' };

export function AllergiesStep() {
  const current = progress.use();
  return current ? <Form current={current} /> : <Redirect href="/" />;
}

function Form({ current: { familyId, childId } }: { current: Progress }) {
  const { t } = useText();
  const advance = useAdvance('allergies');
  const consent = useConsentGate(familyId);
  const added = useAllergies(familyId, childId);
  const [values, setValues] = useState<Record<string, string>>(EMPTY);
  const [blood, setBlood] = useState<string>(NONE);

  const save = useSubmit(
    async ({ finish }: { finish: boolean }) => {
      await consent.ensure();
      if (values.allergen?.trim()) {
        await saveRecord({ familyId, childId, kind: 'allergies' }, values);
        setValues(EMPTY);
      }
      if (blood !== NONE) {
        await saveRecord(
          { familyId, childId, kind: 'bloodGroup' },
          { bloodGroup: blood as BloodGroup },
        );
        setBlood(NONE);
      }
      return finish;
    },
    (finish) => {
      if (finish) void advance();
    },
    (error) => {
      if (error instanceof ApiError && error.code === 'CONSENT_REQUIRED') {
        void queryClient.invalidateQueries({ queryKey: consentsKey(familyId) });
      }
    },
  );
  const errors = useFieldErrors(save.error);
  const typed = Object.values(values).some((value) => value.trim());

  const submit = (finish: boolean) => {
    const medical = typed || blood !== NONE || !finish;
    if (typed || !finish) {
      if (!errors.check(createAllergySchema, values)) return;
    }
    if (medical) {
      if (!consent.allowed()) return;
    } else if (!consent.ticked) {
      // Nothing entered and nothing agreed to: there is nothing to send.
      return void advance();
    }
    save.submit({ finish });
  };

  return (
    <StepScreen
      step="allergies"
      title={t('onboarding:allergiesTitle')}
      back
      onLater={() => void advance()}
      footer={
        <Button
          label={t('actions.next')}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={() => submit(true)}
        />
      }
    >
      <Note>{t('onboarding:allergiesHint')}</Note>
      {consent.block}
      {added.data?.length ? (
        <ListGroup>
          {added.data.map((item) => (
            <ListRow
              key={item.id}
              title={item.allergen}
              {...(item.action ? { subtitle: `${t('health:parentWords')}: ${item.action}` } : {})}
            />
          ))}
        </ListGroup>
      ) : null}
      <RecordFields
        kind="allergies"
        values={values}
        onChange={(name, value) => {
          setValues((before) => ({ ...before, [name]: value }));
          errors.clear(name);
        }}
        fieldError={errors.fieldError}
      />
      <Button
        label={t('onboarding:addAnother')}
        variant="secondary"
        disabled={save.pending}
        onPress={() => submit(false)}
      />
      <SelectField
        label={t('onboarding:bloodGroupOptional')}
        value={blood}
        onChange={setBlood}
        options={[
          { value: NONE, label: t('states.notSpecified') },
          ...bloodGroupSchema.options.map((group) => ({
            value: group as string,
            label: bloodGroupLabel(group),
          })),
        ]}
      />
      <FormError message={errors.formError(RECORD_FIELDS.allergies)} />
    </StepScreen>
  );
}
