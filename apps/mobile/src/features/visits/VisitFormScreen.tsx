import { createVisitSchema, type Doctor, type Visit } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { queryClient } from '../../core/services';
import { Button } from '../../ui/Button';
import { DateField } from '../../ui/DateField';
import { Screen } from '../../ui/Screen';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/Toast';
import { deviceToday, useChild, useFamily } from '../child/data';
import { useFieldErrors, useKept, useSubmit } from '../child/forms';
import { ConfirmSheet, FormError, Gate, NoAccess, Note, SelectField } from '../child/ui';
import { useDoctors } from '../doctors/data';
import { consentsKey, useConsentGate } from '../health/consent';
import { deleteVisit, saveVisit, useVisits } from './data';
import { parseTime } from './time';
import { TimeField } from './TimeField';

const NONE = 'NONE';
const FIELDS = [
  'visitOn',
  'visitTime',
  'doctorId',
  'reason',
  'prescriptions',
  'nextVisitOn',
  'nextVisitTime',
] as const;

type Values = Record<(typeof FIELDS)[number], string>;

const valuesOf = (visit: Visit | undefined): Values => ({
  visitOn: visit?.visitOn ?? deviceToday(),
  visitTime: visit?.visitTime ?? '',
  doctorId: visit?.doctorId ?? NONE,
  reason: visit?.reason ?? '',
  prescriptions: visit?.prescriptions ?? '',
  nextVisitOn: visit?.nextVisitOn ?? '',
  nextVisitTime: visit?.nextVisitTime ?? '',
});

/** What cannot be read as a time is kept as typed, for the form to refuse. */
const timeOf = (typed: string) => parseTime(typed) ?? (typed.trim() || null);

export const visitBody = (values: Values) => ({
  ...values,
  visitTime: timeOf(values.visitTime),
  doctorId: values.doctorId === NONE ? null : values.doctorId,
  nextVisitOn: values.nextVisitOn || null,
  nextVisitTime: timeOf(values.nextVisitTime),
});

export function VisitFormScreen({
  childId,
  itemId,
}: {
  childId: string;
  itemId?: string | undefined;
}) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const visits = useVisits(id, childId, parent && Boolean(itemId));
  const doctors = useDoctors(id, parent);
  const found = useKept(visits.data?.find((visit) => visit.id === itemId));
  const title = t(itemId ? 'visits:edit' : 'visits:add');

  if (family && !parent) {
    return (
      <Screen title={title} back>
        <NoAccess />
      </Screen>
    );
  }
  if (family && (!itemId || found)) {
    return (
      <Form
        familyId={id}
        childId={childId}
        itemId={itemId}
        title={title}
        initial={valuesOf(found)}
        doctors={doctors.data ?? []}
        writable={child?.writable !== false}
      />
    );
  }
  return (
    <Screen title={title} back>
      <Gate queries={[family ? visits : query]}>{() => <Note>{t('errors:NOT_FOUND')}</Note>}</Gate>
    </Screen>
  );
}

function Form({
  familyId,
  childId,
  itemId,
  title,
  initial,
  doctors,
  writable,
}: {
  familyId: string;
  childId: string;
  itemId?: string | undefined;
  title: string;
  initial: Values;
  doctors: readonly Doctor[];
  writable: boolean;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const consent = useConsentGate(familyId);
  const [values, setValues] = useState(initial);
  const [confirming, setConfirming] = useState(false);

  const done = (message: string) => {
    toast({ message });
    router.back();
  };
  const save = useSubmit(
    async (body: object) => {
      await consent.ensure();
      await saveVisit(familyId, childId, body, itemId);
    },
    () => done(t('states.saved')),
    (error) => {
      if (error instanceof ApiError && error.code === 'CONSENT_REQUIRED') {
        void queryClient.invalidateQueries({ queryKey: consentsKey(familyId) });
      }
    },
  );
  const remove = useSubmit(
    () => deleteVisit(familyId, childId, itemId!),
    () => done(t('health:deleted')),
    () => {
      setConfirming(false);
      toast({ message: t('health:deleteFailed'), tone: 'error' });
    },
  );
  const errors = useFieldErrors(save.error);
  const set = (name: keyof Values, value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    errors.clear(name);
  };
  const submit = () => {
    const body = visitBody(values);
    if (!errors.check(createVisitSchema, body)) return;
    if (!consent.allowed()) return;
    save.submit(body);
  };

  return (
    <Screen
      title={title}
      back
      footer={
        <Button
          label={t('actions.save')}
          disabled={!writable || consent.granted === undefined}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={submit}
        />
      }
    >
      {writable ? null : <Note>{t('children:readOnlyHint')}</Note>}
      <DateField
        label={t('visits:date')}
        value={values.visitOn}
        onChange={(value) => set('visitOn', value)}
        error={errors.fieldError('visitOn')}
      />
      <TimeField
        label={t('visits:timeOptional')}
        value={values.visitTime}
        onChange={(value) => set('visitTime', value)}
        invalid={Boolean(errors.fieldError('visitTime'))}
      />
      <SelectField
        label={t('visits:doctor')}
        value={values.doctorId}
        onChange={(value) => set('doctorId', value)}
        error={errors.fieldError('doctorId')}
        options={[
          { value: NONE, label: t('states.notSpecified') },
          ...doctors
            .filter((doctor) => !doctor.archived || doctor.id === initial.doctorId)
            .map((doctor) => ({ value: doctor.id, label: doctor.name })),
        ]}
      />
      <Button
        label={t('visits:doctors.add')}
        variant="ghost"
        onPress={() => router.push('/doctor')}
      />
      <TextField
        label={t('visits:reason')}
        value={values.reason}
        onChangeText={(value) => set('reason', value)}
        error={errors.fieldError('reason')}
        multiline
      />
      <TextField
        label={t('visits:prescriptions')}
        value={values.prescriptions}
        onChangeText={(value) => set('prescriptions', value)}
        error={errors.fieldError('prescriptions')}
        multiline
      />
      <DateField
        label={t('visits:nextVisit')}
        value={values.nextVisitOn}
        onChange={(value) => set('nextVisitOn', value)}
        minimum={values.visitOn}
        error={errors.fieldError('nextVisitOn')}
      />
      {values.nextVisitOn ? (
        <>
          <TimeField
            label={t('visits:nextTime')}
            value={values.nextVisitTime}
            onChange={(value) => set('nextVisitTime', value)}
            invalid={Boolean(errors.fieldError('nextVisitTime'))}
          />
          <Button
            label={t('visits:clearNext')}
            variant="ghost"
            onPress={() => {
              set('nextVisitOn', '');
              set('nextVisitTime', '');
            }}
          />
        </>
      ) : null}
      {consent.block}
      <FormError message={errors.formError(FIELDS)} />
      {itemId ? (
        <Button label={t('actions.delete')} variant="danger" onPress={() => setConfirming(true)} />
      ) : null}
      <ConfirmSheet
        visible={confirming}
        title={t('health:deleteTitle')}
        text={t('health:deleteText')}
        confirmLabel={t('actions.delete')}
        pending={remove.pending}
        onConfirm={() => remove.submit()}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}
