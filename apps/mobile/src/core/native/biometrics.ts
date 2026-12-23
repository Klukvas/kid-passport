import * as LocalAuthentication from 'expo-local-authentication';

export const biometrics = {
  async isAvailable(): Promise<boolean> {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  },
  /** False when the device has neither a passcode nor a biometric. */
  async hasDeviceSecurity(): Promise<boolean> {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    return level !== LocalAuthentication.SecurityLevel.NONE;
  },
  async authenticate(promptMessage: string, cancelLabel: string): Promise<boolean> {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel });
    return result.success;
  },
};
