import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { notifications, type NotificationPermission } from '../../core/native/notifications';
import { registerDevice } from './device';
import { planReminders } from './local';

/** The system permission, read again when the person comes back from the phone settings. */
export function usePermission(familyId: string) {
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useEffect(() => {
    let mounted = true;
    const read = () =>
      notifications.permission().then(
        (value) => mounted && setPermission(value),
        () => undefined,
      );
    void read();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);

  return {
    permission,
    async ask(): Promise<void> {
      const granted = await notifications.requestPermission().catch(() => false);
      setPermission(await notifications.permission());
      // A refusal is registered too, so that the server stops counting on a token.
      await registerDevice().catch(() => undefined);
      if (granted) await planReminders(familyId);
    },
  };
}
