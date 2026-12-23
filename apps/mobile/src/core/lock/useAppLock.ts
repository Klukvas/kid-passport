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

/** The preference could not be read: nothing is shown until it has been. */
export const lockUnknown = createValue(false);

/** Locks at start when enabled. */
export async function loadLock(): Promise<void> {
  let enabled: boolean;
  try {
    enabled = (await secureStore.get(KEY)) === '1';
  } catch {
    // Neither locked nor open: a passing error must not lock someone who never asked for it.
    lockUnknown.set(true);
    return;
  }
  lockEnabled.set(enabled);
  locked.set(enabled);
  lockUnknown.set(false);
}

export async function setLockEnabled(enabled: boolean): Promise<void> {
  lockEnabled.set(enabled);
  lockUnknown.set(false);
  await secureStore.set(KEY, enabled ? '1' : '0');
}

export async function unlock(prompt: string, cancelLabel: string): Promise<void> {
  // With no passcode left there is nothing to check against: the lock goes rather than stay shut.
  if (!(await biometrics.hasDeviceSecurity())) {
    locked.set(false);
    await setLockEnabled(false).catch(() => undefined);
    return;
  }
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
