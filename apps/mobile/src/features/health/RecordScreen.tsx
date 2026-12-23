import { bloodGroupSchema, type BloodGroup } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ApiError } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { queryClient } from '../../core/services';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/Toast';
import { isDetail, useChild, useFamily } from '../child/data';
import { useFieldErrors, useKept, useSubmit } from '../child/forms';
import { bloodGroupLabel } from '../child/format';
import { ConfirmSheet, FormError, Gate, NoAccess, Note, SelectField } from '../child/ui';
import { consentsKey, useConsentGate } from './consent';
import { useAllergies, useConditions, useMedications } from './data';
import {
  deleteRecord,
  isList,
  RECORD_FIELDS,
  RECORD_SCHEMAS,
  saveRecord,
  type RecordKind,
  type RecordTarget,
} from './records';

type Values = Record<string, string>;

const LINES = new Set(['allergen', 'name', 'dosage']);
const NONE = 'NONE';

export function RecordScreen(target: RecordTarget) {
  const { familyId, childId, kind, itemId } = target;
  const { t } = useText();
  const { family, query } = useFamily();
  const id = family?.familyId ?? '';
  const { query: list, child } = useChild(family?.familyId, childId);
  const parent = family?.role === 'PARENT';
  const allergies = useAllergies(id, childId, parent && kind === 'allergies');
  const medications = useMedications(id, childId, parent && kind === 'medications');
  const conditions = useConditions(id, childId, parent && kind === 'conditions');
  const items = { allergies, medications, conditions };
  const source = isList(kind) && itemId ? items[kind] : list;
  const title = t(`health:${kind}.${itemId ? 'edit' : 'add'}`);

  const item = useKept(
    isList(kind) && itemId
      ? (items[kind].data?.find((found) => found.id === itemId) as unknown as Values | undefined)
      : undefined,
  );
  const detail = child && isDetail(child) ? child : undefined;
  const initial: Values | null = !detail
    ? null
    : kind === 'bloodGroup'
      ? { bloodGroup: detail.bloodGroup ?? NONE }
      : kind === 'notes'
        ? { notes: detail.notes ?? '' }
        : itemId && !item
          ? null
          : Object.fromEntries(RECORD_FIELDS[kind].map((name) => [name, item?.[name] ?? '']));

  if (family && !parent) {
    return (
      <Screen title={title} back>
        <NoAccess />
      </Screen>
    );
  }
  if (family && detail && initial) {
    // Allergies, medications and blood group stay editable on every plan.
    const safety = kind === 'allergies' || kind === 'medications' || kind === 'bloodGroup';
    return (
      <Form
        target={{ ...target, familyId: id || familyId }}
        title={title}
        initial={initial}
        writable={safety ? detail.status === 'ACTIVE' : detail.writable}
      />
    );
  }
  return (
    <Screen title={title} back>
      <Gate queries={[family ? source : query]}>{() => <Note>{t('errors:NOT_FOUND')}</Note>}</Gate>
    </Screen>
  );
}

function Form({
  target,
  title,
  initial,
  writable,
}: {
  target: RecordTarget;
  title: string;
  initial: Values;
  writable: boolean;
}) {
  const { familyId, kind, itemId } = target;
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
      await saveRecord(target, body);
    },
    () => done(t('states.saved')),
    (error) => {
      // The consent was withdrawn elsewhere: ask again.
      if (error instanceof ApiError && error.code === 'CONSENT_REQUIRED') {
        void queryClient.invalidateQueries({ queryKey: consentsKey(familyId) });
      }
    },
  );
  const remove = useSubmit(
    () => deleteRecord(target),
    () => done(t('health:deleted')),
    (error) => {
      setConfirming(false);
      toast({ message: t('health:deleteFailed'), tone: 'error' });
      return error;
    },
  );
  const errors = useFieldErrors(save.error);

  const set = (name: string, value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    errors.clear(name);
  };
  // Clearing a single value writes no health data, so it needs no consent.
  const clearing =
    (kind === 'bloodGroup' && values.bloodGroup === NONE) ||
    (kind === 'notes' && !values.notes?.trim());

  const submit = () => {
    const body =
      kind === 'bloodGroup'
        ? { bloodGroup: values.bloodGroup === NONE ? null : (values.bloodGroup as BloodGroup) }
        : values;
    if (!errors.check(RECORD_SCHEMAS[kind], body)) return;
    if (!clearing && !consent.allowed()) return;
    save.submit(body);
  };

  return (
    <Screen
      title={title}
      back
      footer={
        <Button
          label={t('actions.save')}
          disabled={!writable || (!clearing && consent.granted === undefined)}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={submit}
        />
      }
    >
      {writable ? null : <Note>{t('children:readOnlyHint')}</Note>}
      {kind === 'bloodGroup' ? (
        <SelectField
          label={t('children:bloodGroup')}
          value={values.bloodGroup ?? NONE}
          onChange={(value) => set('bloodGroup', value)}
          error={errors.fieldError('bloodGroup')}
          options={[
            { value: NONE, label: t('states.notSpecified') },
            ...bloodGroupSchema.options.map((group) => ({
              value: group as string,
              label: bloodGroupLabel(group),
            })),
          ]}
        />
      ) : (
        <RecordFields kind={kind} values={values} onChange={set} fieldError={errors.fieldError} />
      )}
      {clearing ? null : consent.block}
      {consent.query.data === undefined && consent.query.fetchStatus === 'paused' ? (
        <Note>{t('states.offline')}</Note>
      ) : null}
      <FormError message={errors.formError(RECORD_FIELDS[kind])} />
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

export function RecordFields({
  kind,
  values,
  onChange,
  fieldError,
}: {
  kind: Exclude<RecordKind, 'bloodGroup'>;
  values: Values;
  onChange: (name: string, value: string) => void;
  fieldError: (name: string) => string | null;
}) {
  const { t } = useText();
  const labels = {
    allergen: t('health:allergies.allergen'),
    reaction: t('health:allergies.reaction'),
    action: t('health:allergies.actionParent'),
    name: t('health:medications.name'),
    dosage: t('health:medications.dosage'),
    note: t('health:medications.note'),
    text: t('health:conditions.text'),
    notes: t('children:notes'),
  };
  return (
    <>
      {RECORD_FIELDS[kind].map((name) => (
        <TextField
          key={name}
          label={labels[name]}
          value={values[name] ?? ''}
          onChangeText={(value) => onChange(name, value)}
          error={fieldError(name)}
          multiline={!LINES.has(name)}
        />
      ))}
    </>
  );
}
