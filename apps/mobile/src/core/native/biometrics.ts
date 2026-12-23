import * as LocalAuthentication from 'expo-local-authentication';

export const biometrics = {
  async isAvailable(): Promise<boolean> {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  },
  async authenticate(promptMessage: string, cancelLabel: string): Promise<boolean> {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel });
    return result.success;
  },
};
