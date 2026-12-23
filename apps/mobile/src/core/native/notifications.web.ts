export const notifications = {
  requestPermission: async (): Promise<boolean> => false,
  pushToken: async (): Promise<string> => '',
  scheduleLocal: async (): Promise<string> => '',
  cancelAll: async (): Promise<void> => {},
};
