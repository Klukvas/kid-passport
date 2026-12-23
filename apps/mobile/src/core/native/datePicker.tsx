import DateTimePicker from '@react-native-community/datetimepicker';
import { type ReactNode } from 'react';
import { Platform } from 'react-native';
import { type DatePickerProps } from './datePickerTypes';

const parse = (value: string) => new Date(`${value}T12:00:00`);
const pad = (part: number) => String(part).padStart(2, '0');
const format = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function DatePicker({ value, minimum, maximum, onChange, onClose }: DatePickerProps) {
  return (
    <DateTimePicker
      mode="date"
      value={value ? parse(value) : maximum ? parse(maximum) : new Date()}
      {...(minimum ? { minimumDate: parse(minimum) } : {})}
      {...(maximum ? { maximumDate: parse(maximum) } : {})}
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      onValueChange={(_event, date) => {
        onChange(format(date));
        onClose();
      }}
      onDismiss={onClose}
    />
  );
}

/** The system clock; absent on the web, where the time is typed. `value` is `HH:MM` or empty. */
export const TimePicker: ((props: DatePickerProps) => ReactNode) | null = function TimePicker({
  value,
  onChange,
  onClose,
}: DatePickerProps) {
  const ios = Platform.OS === 'ios';
  return (
    <DateTimePicker
      mode="time"
      is24Hour
      value={new Date(`2000-01-01T${value || '09:00'}:00`)}
      display={ios ? 'spinner' : 'default'}
      onValueChange={(_event, date) => {
        onChange(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
        // The wheel of iOS reports while it turns, so it stays until "done".
        if (!ios) onClose();
      }}
      onDismiss={onClose}
    />
  );
};
