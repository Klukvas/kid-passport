export const biometrics = {
  isAvailable: async (): Promise<boolean> => false,
  hasDeviceSecurity: async (): Promise<boolean> => true,
  authenticate: async (): Promise<boolean> => false,
};
