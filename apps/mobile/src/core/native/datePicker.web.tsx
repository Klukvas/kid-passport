import { createElement } from 'react';
import { type DatePickerProps } from './datePickerTypes';

export function DatePicker({ label, value, minimum, maximum, onChange, onClose }: DatePickerProps) {
  return createElement('input', {
    type: 'date',
    autoFocus: true,
    'aria-label': label,
    defaultValue: value,
    min: minimum,
    max: maximum,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    onBlur: onClose,
    style: { minHeight: 44, font: 'inherit' },
  });
}
