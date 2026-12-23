import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { biometrics } from '../native/biometrics';
import { screenCapture } from '../native/screenCapture';
import { secureStore } from '../native/secureStore';
import { createValue } from '../store';
import { shouldLock } from './policy';

const KEY = 'kp.lock';

export const lockEnabled = createValue(false);
export const locked = createValue(false);
/** True while the app is not in front: its content is hidden from the app switcher. */
export const covered = createValue(false);

/** Locks at start when enabled. */
export async function loadLock(): Promise<void> {
  // When the preference cannot be read the app stays locked; signing out is still offered.
  const enabled = await secureStore.get(KEY).then(
    (value) => value === '1',
    () => true,
  );
  lockEnabled.set(enabled);
  locked.set(enabled);
}

export async function setLockEnabled(enabled: boolean): Promise<void> {
  lockEnabled.set(enabled);
  await secureStore.set(KEY, enabled ? '1' : '0');
}

export async function unlock(prompt: string, cancelLabel: string): Promise<void> {
  if (await biometrics.authenticate(prompt, cancelLabel)) locked.set(false);
}

/** Watches the app state; `covered` hides the content in the app switcher. */
export function useAppLock() {
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    void screenCapture.protectAppSwitcher();
    const listener = AppState.addEventListener('change', (state) => {
      covered.set(state !== 'active');
      if (state === 'background') hiddenAt.current ??= Date.now();
      if (state === 'active') {
        if (shouldLock(lockEnabled.get(), hiddenAt.current, Date.now())) locked.set(true);
        hiddenAt.current = null;
      }
    });
    return () => listener.remove();
  }, []);

  return { covered: covered.use(), locked: locked.use() };
}
