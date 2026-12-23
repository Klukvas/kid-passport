import * as Notifications from 'expo-notifications';

export const notifications = {
  async requestPermission(): Promise<boolean> {
    return (await Notifications.requestPermissionsAsync()).granted;
  },
  async pushToken(projectId: string): Promise<string> {
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  },
  /** The text must never name a child or contain health data. */
  async scheduleLocal(title: string, body: string, at: Date): Promise<string> {
    return Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  },
  async cancelAll(): Promise<void> {
    await Notifications.cancelAllScheduledNotificationsAsync();
  },
};
