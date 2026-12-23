import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { biometrics } from '../native/biometrics';
import { screenCapture } from '../native/screenCapture';
import { secureStore } from '../native/secureStore';
import { createValue } from '../store';
import { shouldLock } from './policy';

const KEY = 'kp.lock';

export const lockEnabled = createValue(false);
export const locked = createValue(false);

/** Locks at start when enabled. */
export async function loadLock(): Promise<void> {
  const enabled = (await secureStore.get(KEY)) === '1';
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
  const [covered, setCovered] = useState(false);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    void screenCapture.protectAppSwitcher();
    const listener = AppState.addEventListener('change', (state) => {
      setCovered(state !== 'active');
      if (state === 'background') hiddenAt.current ??= Date.now();
      if (state === 'active') {
        if (shouldLock(lockEnabled.get(), hiddenAt.current, Date.now())) locked.set(true);
        hiddenAt.current = null;
      }
    });
    return () => listener.remove();
  }, []);

  return { covered, locked: locked.use() };
}
