import { createElement, type ReactNode } from 'react';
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

/** No clock dial on the web: the time is typed, and checked by the form. */
export const TimePicker: ((props: DatePickerProps) => ReactNode) | null = null;
