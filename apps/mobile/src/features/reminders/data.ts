import { reminderPreferencesSchema, userSchema, type ReminderPreference } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api, queryClient } from '../../core/services';
import { familyPath } from '../child/data';
import { deviceTimeZone, fetchMe } from './device';
import { planReminders } from './local';

const path = (familyId: string) => `${familyPath(familyId)}/reminders/preferences`;

export const usePreferences = (familyId: string) =>
  useQuery({
    queryKey: familyKey(familyId, 'reminderPreferences'),
    queryFn: async () =>
      (await api.request(path(familyId), { schema: reminderPreferencesSchema })).preferences,
    enabled: Boolean(familyId),
  });

export const useMe = () => useQuery({ queryKey: ['me', 'profile'], queryFn: () => fetchMe() });

export async function saveReminders(
  familyId: string,
  preferences: readonly ReminderPreference[],
  reminderTime: string,
): Promise<void> {
  await api.request(path(familyId), {
    method: 'PUT',
    body: { preferences },
    schema: reminderPreferencesSchema,
  });
  await api.request('/me', {
    method: 'PATCH',
    body: { reminderTime, timezone: deviceTimeZone() },
    schema: userSchema,
  });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'reminderPreferences') }),
    queryClient.invalidateQueries({ queryKey: ['me', 'profile'] }),
  ]);
  void planReminders(familyId);
}
