import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { locked } from '../../core/lock/useAppLock';
import { notifications } from '../../core/native/notifications';
import { familyCache, meAccessQuery, queryClient } from '../../core/services';
import { childrenQuery } from '../child/data';
import { pendingTap } from './state';
import { tapTarget } from './taps';

/** Opens what a tapped notification is about, after the unlock and only with access. */
export function NotificationTaps() {
  const router = useRouter();
  const tap = pendingTap.use();
  const isLocked = locked.use();

  useEffect(() => notifications.onTap((data) => pendingTap.set(data)), []);

  useEffect(() => {
    if (!tap || isLocked) return;
    pendingTap.set(null);
    void (async () => {
      // Asked now; without a network what the device was last told decides.
      const families = await queryClient.fetchQuery({ ...meAccessQuery, staleTime: 0 }).then(
        (access) => access.families,
        () =>
          Object.entries(familyCache.families()).map(([familyId, { role }]) => ({
            familyId,
            role,
          })),
      );
      const familyId = families[0]?.familyId;
      const children = familyId
        ? await queryClient.ensureQueryData(childrenQuery(familyId)).catch(() => [])
        : [];
      const target = tapTarget(
        tap,
        families,
        children.map((child) => child.id),
      );
      if (target) router.push(target);
    })();
  }, [tap, isLocked, router]);

  return null;
}
