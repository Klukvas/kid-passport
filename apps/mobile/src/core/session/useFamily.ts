import { familySchema, type Role } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { api, familyCache, meAccessQuery } from '../services';
import { useSession } from './useSession';

export interface CurrentFamily {
  familyId: string;
  role: Role;
  isOwner: boolean;
}

/** Null until the person belongs to a family. Offline the cache index still knows the role. */
export function useCurrentFamily(): CurrentFamily | null {
  const { status } = useSession();
  const { data } = useQuery({ ...meAccessQuery, enabled: status === 'signedIn' });
  if (data) return data.families[0] ?? null;
  const [cached] = Object.entries(familyCache.families());
  return cached ? { familyId: cached[0], role: cached[1].role, isOwner: false } : null;
}

/** Null while there is no family, or it has no name, or the name has not been loaded yet. */
export function useFamilyName(familyId: string | undefined): string | null {
  const { data } = useQuery({
    queryKey: ['family', familyId, 'profile'],
    queryFn: () => api.request(`/families/${familyId}`, { schema: familySchema }),
    enabled: Boolean(familyId),
  });
  return data?.name ?? null;
}
