import { AppState } from 'react-native';
import { secureStore } from '../../core/native/secureStore';
import { type SessionHook } from '../../core/session/hooks';
import { familyCache, queryClient } from '../../core/services';
import { languagePreference } from '../../core/i18n';
import { forgetDelivery, registerDevice, syncProfile } from './device';
import { cancelReminders, planReminders, PLANNED_KEY } from './local';
import { pendingTap, PROMPT_KEY } from './state';

let stop: (() => void) | undefined;

const families = () =>
  Object.entries(familyCache.families())
    .map(([id, { role, version }]) => `${id}:${role}:${version}`)
    .join(',');

function watch(): () => void {
  const sync = () => {
    void syncProfile().catch(() => undefined);
    void registerDevice().catch(() => undefined);
  };
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') sync();
  });
  const language = languagePreference.subscribe(() => void syncProfile().catch(() => undefined));
  // A family lost or a role changed takes its notifications with it, wherever the person is.
  let known = families();
  const access = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.query.queryKey[0] !== 'me') return;
    const now = families();
    if (now === known) return;
    known = now;
    const [first] = Object.keys(familyCache.families());
    void cancelReminders();
    if (first) void planReminders(first);
  });
  return () => {
    app.remove();
    language();
    access();
  };
}

/** Nothing here may hold up signing in or out. */
export const reminderSession: SessionHook = {
  async signIn(_userId, signal) {
    stop?.();
    stop = watch();
    await Promise.allSettled([syncProfile(signal), registerDevice(signal)]);
  },
  async signOut() {
    stop?.();
    stop = undefined;
    forgetDelivery();
    pendingTap.set(null);
    await cancelReminders();
  },
  async wipe() {
    forgetDelivery();
    pendingTap.set(null);
    await cancelReminders();
    await secureStore.delete(PLANNED_KEY);
    await secureStore.delete(PROMPT_KEY);
  },
};
