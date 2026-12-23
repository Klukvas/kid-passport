import { type ReminderPreference } from '@kp/shared';
import { useRouter } from 'expo-router';
import { Bell } from 'lucide-react-native';
import { useState } from 'react';
import { errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { notifications } from '../../core/native/notifications';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { EmptyState } from '../../ui/EmptyState';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { useFamily } from '../child/data';
import { useSubmit } from '../child/forms';
import { FormError, Gate, Note, SelectField } from '../child/ui';
import { parseTime } from '../visits/time';
import { TimeField } from '../visits/TimeField';
import { saveReminders, useMe, usePreferences } from './data';
import { deviceTimeZone } from './device';
import { usePermission } from './permission';

const LEAD_CHOICES = [0, 1, 2, 3, 7, 14];

export function RemindersScreen() {
  const { t } = useText();
  const { family, query } = useFamily();
  const id = family?.familyId ?? '';
  const preferences = usePreferences(id);
  const me = useMe();

  if (preferences.data && me.data) {
    if (preferences.data.length === 0) {
      return (
        <Screen title={t('reminders:title')} back>
          <EmptyState icon={Bell} title={t('reminders:none')} text={t('reminders:noneText')} />
        </Screen>
      );
    }
    return <Form familyId={id} initial={preferences.data} initialTime={me.data.reminderTime} />;
  }
  return (
    <Screen title={t('reminders:title')} back>
      <Gate queries={family ? [preferences, me] : [query]}>
        {() => <Note>{t('errors:NOT_FOUND')}</Note>}
      </Gate>
    </Screen>
  );
}

function Form({
  familyId,
  initial,
  initialTime,
}: {
  familyId: string;
  initial: readonly ReminderPreference[];
  initialTime: string;
}) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const [preferences, setPreferences] = useState(initial);
  const [time, setTime] = useState(initialTime);
  const [invalid, setInvalid] = useState(false);
  const { permission, ask } = usePermission(familyId);
  const allow = useSubmit(ask);
  const save = useSubmit(
    (reminderTime: string) => saveReminders(familyId, preferences, reminderTime),
    () => {
      toast({ message: t('states.saved') });
      router.back();
    },
  );
  const change = (kind: ReminderPreference['kind'], next: Partial<ReminderPreference>) =>
    setPreferences((list) => list.map((p) => (p.kind === kind ? { ...p, ...next } : p)));
  const submit = () => {
    const parsed = parseTime(time);
    setInvalid(!parsed);
    if (parsed) save.submit(parsed);
  };
  const visit = preferences.find((p) => p.kind === 'VISIT');

  return (
    <Screen
      title={t('reminders:title')}
      back
      footer={
        <Button
          label={t('actions.save')}
          loading={save.pending}
          loadingLabel={t('states.saving')}
          onPress={submit}
        />
      }
    >
      {permission === 'undetermined' ? (
        <>
          <Note>{t('reminders:promptText')}</Note>
          <Button
            label={t('reminders:allow')}
            variant="secondary"
            loading={allow.pending}
            onPress={() => allow.submit()}
          />
        </>
      ) : permission === 'denied' ? (
        <>
          <Note>{t('reminders:denied')}</Note>
          <Button
            label={t('reminders:openSettings')}
            variant="secondary"
            onPress={() => void notifications.openSettings()}
          />
        </>
      ) : permission === 'granted' ? (
        <Note>{t('reminders:on')}</Note>
      ) : null}
      <SectionHeader title={t('reminders:enabled')} />
      {preferences.map((preference) => (
        <Checkbox
          key={preference.kind}
          label={t(`reminders:kinds.${preference.kind}`)}
          description={t(`reminders:kindHint.${preference.kind}`)}
          checked={preference.enabled}
          onChange={(enabled) => change(preference.kind, { enabled })}
        />
      ))}
      {visit?.enabled ? (
        <SelectField
          label={t('reminders:leadDays')}
          value={String(visit.leadDays)}
          onChange={(value) => change('VISIT', { leadDays: Number(value) })}
          options={[...new Set([...LEAD_CHOICES, visit.leadDays])]
            .sort((a, b) => a - b)
            .map((days) => ({
              value: String(days),
              label:
                days === 0
                  ? t('reminders:lead.sameDay')
                  : t('reminders:lead.days', { count: days }),
            }))}
        />
      ) : null}
      {preferences.some((p) => p.kind !== 'VISIT') ? (
        <Note>{t('reminders:calendarHint')}</Note>
      ) : null}
      <TimeField
        label={t('reminders:time')}
        value={time}
        onChange={(value) => {
          setTime(value);
          setInvalid(false);
        }}
        invalid={invalid}
      />
      <Note>{t('reminders:timeZone', { zone: deviceTimeZone() })}</Note>
      <FormError message={save.error ? t(errorMessageKey(save.error)) : null} />
    </Screen>
  );
}
