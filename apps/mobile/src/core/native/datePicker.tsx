import DateTimePicker from '@react-native-community/datetimepicker';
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
