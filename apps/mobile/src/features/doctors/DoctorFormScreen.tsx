import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { useToast } from '../../ui/Toast';
import { useFamily } from '../child/data';
import { useFieldErrors, useKept, useSubmit } from '../child/forms';
import { ConfirmSheet, FormError, Gate, NoAccess, Note } from '../child/ui';
import {
  deleteDoctor,
  DOCTOR_FIELDS,
  doctorBody,
  doctorSchemaFor,
  emptyDoctor,
  saveDoctor,
  useDoctors,
  type DoctorValues,
} from './data';
import { DoctorFields } from './DoctorFields';

export function DoctorFormScreen({ itemId }: { itemId?: string | undefined }) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const doctors = useDoctors(family?.familyId ?? '', parent && Boolean(itemId));
  const found = useKept(doctors.data?.find((doctor) => doctor.id === itemId));
  const title = t(itemId ? 'visits:doctors.edit' : 'visits:doctors.add');

  if (family && !parent) {
    return (
      <Screen title={title} back>
        <NoAccess />
      </Screen>
    );
  }
  if (family && (!itemId || found)) {
    const initial = found
      ? {
          name: found.name,
          specialty: found.specialty ?? '',
          clinic: found.clinic ?? '',
          phone: found.phone ?? '',
          address: found.address ?? '',
        }
      : emptyDoctor;
    return <Form familyId={family.familyId} itemId={itemId} title={title} initial={initial} />;
  }
  return (
    <Screen title={title} back>
      <Gate queries={[family ? doctors : query]}>{() => <Note>{t('errors:NOT_FOUND')}</Note>}</Gate>
    </Screen>
  );
}

function Form({
  familyId,
  itemId,
  title,
  initial,
}: {
  familyId: string;
  itemId?: string | undefined;
  title: string;
  initial: DoctorValues;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const done = (message: string) => {
    toast({ message });
    router.back();
  };
  const save = useSubmit(
    (body: object) => saveDoctor(familyId, body, itemId),
    () => done(t('states.saved')),
  );
  const remove = useSubmit(
    () => deleteDoctor(familyId, itemId!),
    () => done(t('health:deleted')),
    () => {
      setConfirming(false);
      toast({ message: t('health:deleteFailed'), tone: 'error' });
    },
  );
  const errors = useFieldErrors(save.error);

  return (
    <Screen
      title={title}
      back
      footer={
        <Button
          label={t('actions.save')}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={() => {
            const body = doctorBody(values);
            if (errors.check(doctorSchemaFor, body)) save.submit(body);
          }}
        />
      }
    >
      <DoctorFields
        values={values}
        onChange={(name, value) => {
          setValues((current) => ({ ...current, [name]: value }));
          errors.clear(name);
        }}
        fieldError={errors.fieldError}
      />
      <FormError message={errors.formError(DOCTOR_FIELDS)} />
      {itemId ? (
        <Button label={t('actions.delete')} variant="danger" onPress={() => setConfirming(true)} />
      ) : null}
      <ConfirmSheet
        visible={confirming}
        title={t('visits:doctors.deleteTitle')}
        text={t('visits:doctors.deleteText')}
        confirmLabel={t('actions.delete')}
        pending={remove.pending}
        onConfirm={() => remove.submit()}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}
