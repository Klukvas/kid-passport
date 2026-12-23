import * as Notifications from 'expo-notifications';

export const notifications = {
  async requestPermission(): Promise<boolean> {
    return (await Notifications.requestPermissionsAsync()).granted;
  },
  async pushToken(projectId: string): Promise<string> {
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
