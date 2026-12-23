import {
  createVaccineRecordSchema,
  updateVaccineRecordSchema,
  type CalendarItem,
  type VaccineRecord,
} from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { DateField } from '../../ui/DateField';
import { Screen } from '../../ui/Screen';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/Toast';
import { deviceToday, isDetail, useChild, useFamily } from '../child/data';
import { useFieldErrors, useKept, useSubmit } from '../child/forms';
import { ConfirmSheet, FormError, Gate, NoAccess, Note } from '../child/ui';
import { useConsentGate } from '../health/consent';
import { deleteRecord, saveRecord, useVaccinations } from './data';
import { useItemText } from './text';

const FIELDS = ['customName', 'doneOn', 'note'] as const;

export interface VaccineTarget {
  childId: string;
  /** An item of the calendar. */
  doseKey?: string | undefined;
  /** An entry that is not an item of the shown calendar; neither: a new one. */
  recordId?: string | undefined;
}

export function VaccineScreen({ childId, doseKey, recordId }: VaccineTarget) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const vaccinations = useVaccinations(id, childId, parent);
  const item = useKept(vaccinations.data?.items.find((found) => found.doseKey === doseKey));
  const other = useKept(vaccinations.data?.otherRecords.find((found) => found.id === recordId));
  const own = !doseKey && !recordId;
  const title = own ? t('vaccinations:addOwn') : t('vaccinations:ownTitle');

  if (family && !parent) {
    return (
      <Screen title={title} back>
        <NoAccess />
      </Screen>
    );
  }
  if (family && child && vaccinations.data && (own || item || other)) {
    return (
      <Form
        // A mark made or removed elsewhere starts the form over.
        key={item?.record?.id ?? other?.id ?? 'new'}
        familyId={id}
        childId={childId}
        item={item}
        record={item ? (item.record ?? undefined) : other}
        birthDate={isDetail(child) ? child.birthDate : undefined}
        writable={child.writable}
      />
    );
  }
  return (
    <Screen title={title} back>
      <Gate queries={[family ? vaccinations : query]}>
        {() => <Note>{t('errors:NOT_FOUND')}</Note>}
      </Gate>
    </Screen>
  );
}

function Form({
  familyId,
  childId,
  item,
  record,
  birthDate,
  writable,
}: {
  familyId: string;
  childId: string;
  item: CalendarItem | undefined;
  record: VaccineRecord | undefined;
  birthDate: string | undefined;
  writable: boolean;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const text = useItemText();
  const consent = useConsentGate(familyId);
  const today = deviceToday();
  const own = !item && (!record || record.customName !== null);
  const [name, setName] = useState(record?.customName ?? '');
  const [doneOn, setDoneOn] = useState(record?.doneOn ?? '');
  const [note, setNote] = useState(record?.note ?? '');
  const [confirming, setConfirming] = useState(false);

  const done = (message: string) => {
    toast({ message });
    router.back();
  };
  const body = {
    ...(own ? { customName: name } : {}),
    ...(item && !record ? { doseKey: item.doseKey } : {}),
    doneOn: doneOn || null,
    note: note.trim() ? note : null,
  };
  const save = useSubmit(
    async () => {
      await consent.ensure();
      await saveRecord(familyId, childId, body, record?.id);
    },
    () => done(record || own ? t('states.saved') : t('vaccinations:marked')),
  );
  const remove = useSubmit(
    () => deleteRecord(familyId, childId, record!.id),
    () => done(own ? t('health:deleted') : t('vaccinations:unmarked')),
    () => {
      setConfirming(false);
      toast({ message: t('health:deleteFailed'), tone: 'error' });
    },
  );
  const errors = useFieldErrors(save.error);
  const submit = () => {
    if (!errors.check(record ? updateVaccineRecordSchema : createVaccineRecordSchema, body)) return;
    if (!consent.allowed()) return;
    save.submit();
  };

  const title = item
    ? text.disease(item.disease)
    : own
      ? t(record ? 'vaccinations:ownTitle' : 'vaccinations:addOwn')
      : t('vaccinations:ownTitle');
  const facts = item
    ? [
        text.dose(item),
        text.period(item) ?? t('vaccinations:states.undated'),
        item.note ? t(`vaccinations:notes.${item.note}`) : null,
        item.sexUnspecified
          ? `${t('vaccinations:sexUnspecified')} ${t('vaccinations:sexHint')}`
          : null,
        item.needsConfirmation ? t('vaccinations:needsConfirmation') : null,
        !record && item.state === 'upcoming' ? t('vaccinations:notYet') : null,
      ].filter((line): line is string => Boolean(line))
    : record && !own
      ? [t('vaccinations:otherMark')]
      : [];

  return (
    <Screen
      title={title}
      back
      footer={
        writable ? (
          <Button
            label={
              record
                ? t('vaccinations:saveChanges')
                : own
                  ? t('actions.save')
                  : t('vaccinations:mark')
            }
            disabled={consent.granted === undefined}
            loading={save.pending}
            loadingLabel={t('states.saving')}
            onPress={submit}
          />
        ) : null
      }
    >
      {facts.map((line) => (
        <Note key={line}>{line}</Note>
      ))}
      {writable ? null : <Note>{t('vaccinations:readOnly')}</Note>}
      {own && writable ? (
        <TextField
          label={t('vaccinations:ownName')}
          value={name}
          onChangeText={(value) => {
            setName(value);
            errors.clear('customName');
          }}
          error={errors.fieldError('customName')}
        />
      ) : null}
      {writable ? (
        <>
          <DateField
            label={t('vaccinations:doneOnOptional')}
            value={doneOn}
            onChange={(value) => {
              setDoneOn(value);
              errors.clear('doneOn');
            }}
            {...(birthDate ? { minimum: birthDate } : {})}
            maximum={today}
            error={errors.fieldError('doneOn')}
          />
          {doneOn ? (
            <Button
              label={t('vaccinations:clearDate')}
              variant="ghost"
              onPress={() => setDoneOn('')}
            />
          ) : null}
          <TextField
            label={t('vaccinations:noteOptional')}
            value={note}
            onChangeText={(value) => {
              setNote(value);
              errors.clear('note');
            }}
            error={errors.fieldError('note')}
            multiline
          />
          {consent.block}
        </>
      ) : record ? (
        <Note>{text.done(record)}</Note>
      ) : null}
      <FormError message={errors.formError(FIELDS)} />
      {record ? (
        <Button
          label={own ? t('actions.delete') : t('vaccinations:unmark')}
          variant="danger"
          onPress={() => setConfirming(true)}
        />
      ) : null}
      <ConfirmSheet
        visible={confirming}
        title={t(own ? 'vaccinations:deleteOwnTitle' : 'vaccinations:unmarkTitle')}
        text={t(own ? 'health:deleteText' : 'vaccinations:unmarkText')}
        confirmLabel={own ? t('actions.delete') : t('vaccinations:unmark')}
        pending={remove.pending}
        onConfirm={() => remove.submit()}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}
