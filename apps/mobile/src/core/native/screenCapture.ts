import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';

export const screenCapture = {
  prevent: (key: string) => ScreenCapture.preventScreenCaptureAsync(key),
  allow: (key: string) => ScreenCapture.allowScreenCaptureAsync(key),
  /** iOS only; Android hides the preview of windows that forbid capture. */
  protectAppSwitcher: async () => {
    if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync();
  },
};
