import { Platform } from 'react-native';
import { TextField, type TextFieldProps } from './TextField';
import { fontFamily } from './fonts';
import { normaliseCode } from './codeInput';

export interface CodeFieldProps extends Omit<
  TextFieldProps,
  'value' | 'onChangeText' | 'onChange'
> {
  length: 6 | 12;
  value: string;
  onChange: (code: string) => void;
}

/** One input, not one per digit: OS autofill and paste work without extra code. */
export function CodeField({ length, value, onChange, ...props }: CodeFieldProps) {
  return (
    <TextField
      {...props}
      value={value}
      onChangeText={(text) => onChange(normaliseCode(text, length))}
      autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
      textContentType="oneTimeCode"
      keyboardType={length === 6 ? 'number-pad' : 'default'}
      autoCapitalize="none"
      autoCorrect={false}
      style={{
        fontFamily: fontFamily(700),
        textAlign: 'center',
        letterSpacing: length === 6 ? 8 : 2,
        fontVariant: ['tabular-nums'],
      }}
    />
  );
}
