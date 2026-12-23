import { brand } from '@kp/config';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

/** `undetermined`: the system can still ask. */
export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

// Without a handler nothing is shown while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export const notifications = {
  async permission(): Promise<NotificationPermission> {
    const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    return granted ? 'granted' : canAskAgain ? 'undetermined' : 'denied';
  },
  async requestPermission(): Promise<boolean> {
    // Android shows its prompt only once a channel exists.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: brand.name,
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    return (await Notifications.requestPermissionsAsync()).granted;
  },
  openSettings: (): Promise<void> => Linking.openSettings(),
  /** Null when this build has no push project: reminders are then planned on the device. */
  async pushToken(): Promise<string | null> {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
      ?.eas?.projectId;
    if (!projectId) return null;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  },
  /** The text must never name a child or contain health data. */
  async scheduleLocal(
    title: string,
    body: string,
    at: Date,
    data: Record<string, string> = {},
  ): Promise<string> {
    return Notifications.scheduleNotificationAsync({
      content: { title, body, data },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  },
  cancel: (id: string) => Notifications.cancelScheduledNotificationAsync(id),
  /** Also called for the tap that started the app. Returns the unsubscribe function. */
  onTap(listener: (data: Record<string, unknown>) => void): () => void {
    const handle = (response: Notifications.NotificationResponse) =>
      listener(response.notification.request.content.data ?? {});
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      Notifications.clearLastNotificationResponse();
      handle(last);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  },
  async cancelAll(): Promise<void> {
    await Notifications.cancelAllScheduledNotificationsAsync();
  },
};
