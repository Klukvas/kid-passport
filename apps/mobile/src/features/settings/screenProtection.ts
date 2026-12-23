import { Platform } from 'react-native';
import { lockEnabled } from '../../core/lock/useAppLock';
import { screenCapture } from '../../core/native/screenCapture';

const KEY = 'app-lock';

/** On Android a locked app also forbids screenshots, which hides it in the app switcher. */
export function protectWhileLockIsOn(platform: string = Platform.OS): () => void {
  if (platform !== 'android') return () => {};
  const apply = () =>
    void (lockEnabled.get() ? screenCapture.prevent(KEY) : screenCapture.allow(KEY)).catch(
      () => undefined,
    );
  apply();
  return lockEnabled.subscribe(apply);
}
