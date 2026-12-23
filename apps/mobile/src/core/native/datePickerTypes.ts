export interface DatePickerProps {
  label: string;
  value: string;
  minimum?: string | undefined;
  maximum?: string | undefined;
  onChange: (value: string) => void;
  onClose: () => void;
}
