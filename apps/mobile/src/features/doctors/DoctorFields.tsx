import { useText } from '../../core/i18n/useText';
import { TextField } from '../../ui/TextField';
import { DOCTOR_FIELDS, type DoctorValues } from './data';

export function DoctorFields({
  values,
  onChange,
  fieldError,
  names = DOCTOR_FIELDS,
}: {
  values: DoctorValues;
  onChange: (name: keyof DoctorValues, value: string) => void;
  fieldError: (name: string) => string | null;
  names?: readonly (keyof DoctorValues)[];
}) {
  const { t } = useText();
  return (
    <>
      {names.map((name) => (
        <TextField
          key={name}
          label={t(`visits:doctors.${name}`)}
          value={values[name]}
          onChangeText={(value) => onChange(name, value)}
          error={fieldError(name)}
          multiline={name === 'address'}
          {...(name === 'phone' ? { inputMode: 'tel' as const } : {})}
        />
      ))}
    </>
  );
}
