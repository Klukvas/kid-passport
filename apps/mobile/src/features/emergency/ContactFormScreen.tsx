import { CONTACT_RELATIONS, createContactSchema, type EmergencyContact } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Segmented } from '../../ui/Segmented';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/Toast';
import { useChildren, useFamily } from '../child/data';
import { useFieldErrors, useKept, useSubmit } from '../child/forms';
import { ConfirmSheet, FormError, Gate, NoAccess, Note, SelectField } from '../child/ui';
import { deleteContact, refreshCards, saveContact, useContacts } from './data';

const FIELDS = ['name', 'phone', 'relationKey', 'childId'] as const;

interface Values {
  name: string;
  phone: string;
  relationKey: EmergencyContact['relationKey'];
  scope: 'child' | 'all';
}

export function ContactFormScreen({
  childId,
  itemId,
}: {
  childId: string;
  itemId?: string | undefined;
}) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const contacts = useContacts(family?.familyId ?? '', parent && Boolean(itemId));
  const found = useKept(contacts.data?.find((contact) => contact.id === itemId));
  const title = t(itemId ? 'emergency:editContact' : 'emergency:addContact');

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
        familyId={family.familyId}
        childId={childId}
        itemId={itemId}
        title={title}
        initial={{
          name: found?.name ?? '',
          phone: found?.phone ?? '',
          relationKey: found?.relationKey ?? 'mother',
          scope: found && found.childId ? 'child' : 'all',
        }}
      />
    );
  }
  return (
    <Screen title={title} back>
      <Gate queries={[family ? contacts : query]}>
        {() => <Note>{t('errors:NOT_FOUND')}</Note>}
      </Gate>
    </Screen>
  );
}

function Form({
  familyId,
  childId,
  itemId,
  title,
  initial,
}: {
  familyId: string;
  childId: string;
  itemId?: string | undefined;
  title: string;
  initial: Values;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const children = useChildren(familyId);
  const [values, setValues] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const several = (children.data?.length ?? 0) > 1;

  const done = (message: string) => {
    // A contact may be on the card of every child.
    void refreshCards(familyId, children.data?.map((child) => child.id) ?? [childId]);
    toast({ message });
    router.back();
  };
  const save = useSubmit(
    (body: object) => saveContact(familyId, body, itemId),
    () => done(t('states.saved')),
  );
  const remove = useSubmit(
    () => deleteContact(familyId, itemId!),
    () => done(t('health:deleted')),
    () => {
      setConfirming(false);
      toast({ message: t('health:deleteFailed'), tone: 'error' });
    },
  );
  const errors = useFieldErrors(save.error);
  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((current) => ({ ...current, [name]: value }));
    errors.clear(name);
  };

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
            const { scope, ...rest } = values;
            const body = { ...rest, childId: scope === 'child' ? childId : null };
            if (errors.check(createContactSchema, body)) save.submit(body);
          }}
        />
      }
    >
      <TextField
        label={t('emergency:contactName')}
        value={values.name}
        onChangeText={(value) => set('name', value)}
        error={errors.fieldError('name')}
        autoCapitalize="words"
      />
      <TextField
        label={t('emergency:contactPhone')}
        value={values.phone}
        onChangeText={(value) => set('phone', value)}
        error={errors.fieldError('phone')}
        inputMode="tel"
        autoComplete="tel"
      />
      <SelectField
        label={t('emergency:contactRelation')}
        value={values.relationKey}
        onChange={(value) => set('relationKey', value)}
        options={CONTACT_RELATIONS.map((relation) => ({
          value: relation,
          label: t(`emergency:relation.${relation}`),
        }))}
      />
      {several || values.scope === 'child' ? (
        <Segmented
          label={t('emergency:contactFor')}
          value={values.scope}
          onChange={(value) => set('scope', value)}
          options={[
            { value: 'all', label: t('emergency:forAll') },
            { value: 'child', label: t('emergency:forThis') },
          ]}
        />
      ) : null}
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
