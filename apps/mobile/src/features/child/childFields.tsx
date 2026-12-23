import { addToDate, createChildSchemaFor, type CreateChild } from '@kp/shared';
import { getLocales } from 'expo-localization';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { type Photo } from '../../core/native/camera';
import { DateField } from '../../ui/DateField';
import { Segmented } from '../../ui/Segmented';
import { TextField } from '../../ui/TextField';
import { deviceToday } from './data';
import { useFieldErrors } from './forms';
import { PhotoControl } from './PhotoControl';

export interface ChildValues {
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: 'FEMALE' | 'MALE' | 'NONE';
  calendarCountry: 'UA' | 'PL';
}

export const CHILD_FIELDS = ['firstName', 'lastName', 'birthDate', 'calendarCountry'];

/** The calendar of the region of the phone, or of its language. */
export function suggestedCountry(): 'UA' | 'PL' {
  const [locale] = getLocales();
  if (locale?.regionCode === 'PL' || locale?.regionCode === 'UA') return locale.regionCode;
  return locale?.languageCode === 'pl' ? 'PL' : 'UA';
}

export const emptyChild = (): ChildValues => ({
  firstName: '',
  lastName: '',
  birthDate: '',
  sex: 'NONE',
  calendarCountry: suggestedCountry(),
});

/** State of the child form: the same for the first child, a sibling and an edit. */
export function useChildForm(initial: () => ChildValues, serverError: unknown) {
  const [values, setValues] = useState(initial);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const errors = useFieldErrors(serverError);
  return {
    values,
    photo,
    setPhoto,
    errors,
    set<K extends keyof ChildValues>(name: K, value: ChildValues[K]) {
      setValues((current) => ({ ...current, [name]: value }));
      errors.clear(name);
    },
    /** The request body, or null after marking what is wrong. */
    body(): CreateChild | null {
      const body = {
        ...values,
        sex: values.sex === 'NONE' ? null : values.sex,
        lastName: values.lastName || null,
        // A vaccine scheme chosen for Poland is refused together with another country.
        ...(values.calendarCountry === 'PL' ? {} : { calendarVariant: null }),
      };
      const checked = errors.check(createChildSchemaFor(deviceToday()), body);
      return checked ? (body as CreateChild) : null;
    },
  };
}

export function ChildFields({
  form,
  photoUri,
  photoBusy,
  onPhoto,
  onRemovePhoto,
}: {
  form: ReturnType<typeof useChildForm>;
  photoUri?: string | null;
  photoBusy?: boolean;
  onPhoto?: (photo: Photo) => void;
  onRemovePhoto?: () => void;
}) {
  const { t } = useText();
  const { values, set, errors } = form;
  const today = deviceToday();
  return (
    <>
      <TextField
        label={t('children:firstName')}
        value={values.firstName}
        onChangeText={(value) => set('firstName', value)}
        error={errors.fieldError('firstName')}
        autoCapitalize="words"
        autoComplete="off"
      />
      <DateField
        label={t('children:birthDate')}
        value={values.birthDate}
        onChange={(value) => set('birthDate', value)}
        minimum={addToDate(addToDate(today, { years: -18 }), { days: 1 })}
        maximum={today}
        error={errors.fieldError('birthDate')}
      />
      <TextField
        label={t('children:lastNameOptional')}
        value={values.lastName}
        onChangeText={(value) => set('lastName', value)}
        error={errors.fieldError('lastName')}
        autoCapitalize="words"
        autoComplete="off"
      />
      <PhotoControl
        name={values.firstName}
        uri={form.photo?.uri ?? photoUri ?? null}
        busy={photoBusy ?? false}
        onPick={onPhoto ?? form.setPhoto}
        onRemove={form.photo ? () => form.setPhoto(null) : onRemovePhoto}
      />
      <Segmented
        label={t('children:sex')}
        value={values.sex}
        onChange={(value) => set('sex', value)}
        options={[
          { value: 'FEMALE', label: t('children:female') },
          { value: 'MALE', label: t('children:male') },
          { value: 'NONE', label: t('states.notSpecified') },
        ]}
      />
      <Segmented
        label={t('children:calendar')}
        value={values.calendarCountry}
        onChange={(value) => set('calendarCountry', value)}
        options={[
          { value: 'UA', label: t('children:calendarUA') },
          { value: 'PL', label: t('children:calendarPL') },
        ]}
      />
    </>
  );
}
