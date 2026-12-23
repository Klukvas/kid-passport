export const notifications = {
  requestPermission: async (): Promise<boolean> => false,
  pushToken: async (): Promise<string> => '',
  scheduleLocal: async (): Promise<string> => '',
  cancel: async (): Promise<void> => {},
  onTap: (): (() => void) => () => {},
  cancelAll: async (): Promise<void> => {},
};
