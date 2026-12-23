import { type NotificationPermission } from './notifications';

/** The web build has no notifications: asking is refused, so that screens can be exercised. */
let state: NotificationPermission = 'undetermined';

export const notifications = {
  permission: async (): Promise<NotificationPermission> => state,
  requestPermission: async (): Promise<boolean> => {
    state = 'denied';
    return false;
  },
  openSettings: async (): Promise<void> => {},
  pushToken: async (): Promise<string | null> => null,
  scheduleLocal: async (): Promise<string> => '',
  cancel: async (): Promise<void> => {},
  onTap: (): (() => void) => () => {},
  cancelAll: async (): Promise<void> => {},
};
