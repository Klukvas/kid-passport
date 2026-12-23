import { Redirect } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { useFieldErrors, useSubmit } from '../child/forms';
import { FormError, Note } from '../child/ui';
import {
  DOCTOR_FIELDS,
  doctorBody,
  doctorSchemaFor,
  emptyDoctor,
  saveDoctor,
} from '../doctors/data';
import { DoctorFields } from '../doctors/DoctorFields';
import { progress, type Progress } from './progress';
import { StepScreen, useAdvance } from './Step';

export function DoctorsStep() {
  const current = progress.use();
  return current ? <Form current={current} /> : <Redirect href="/" />;
}

function Form({ current: { familyId } }: { current: Progress }) {
  const { t } = useText();
  const advance = useAdvance('doctors');
  const [values, setValues] = useState(emptyDoctor);
  const save = useSubmit(
    (body: object) => saveDoctor(familyId, body),
    () => void advance(),
  );
  const errors = useFieldErrors(save.error);
  const typed = Object.values(values).some((value) => value.trim());

  return (
    <StepScreen
      step="doctors"
      title={t('onboarding:doctorsTitle')}
      back
      onLater={() => void advance()}
      footer={
        <Button
          label={t('actions.next')}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={() => {
            if (!typed) return void advance();
            const body = doctorBody(values);
            if (errors.check(doctorSchemaFor, body)) save.submit(body);
          }}
        />
      }
    >
      <Note>{t('onboarding:doctorsHint')}</Note>
      <DoctorFields
        values={values}
        names={['name', 'specialty', 'phone']}
        onChange={(name, value) => {
          setValues((before) => ({ ...before, [name]: value }));
          errors.clear(name);
        }}
        fieldError={errors.fieldError}
      />
      <FormError message={errors.formError(DOCTOR_FIELDS)} />
    </StepScreen>
  );
}
