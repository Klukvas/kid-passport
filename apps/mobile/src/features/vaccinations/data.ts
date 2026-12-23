import {
  vaccinationsSchema,
  vaccineRecordListSchema,
  vaccineRecordSchema,
  type CalendarCountry,
  type CalendarVariant,
  type Vaccinations,
} from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { familyKey } from '../../core/access/persist';
import { ApiError } from '../../core/api/errors';
import { api, queryClient } from '../../core/services';
import { createValue } from '../../core/store';
import { childPath, refreshChildren } from '../child/data';
import { consentsKey } from '../health/consent';
import { planReminders } from '../reminders/local';

const path = (familyId: string, childId: string) => `${childPath(familyId, childId)}/vaccinations`;

export const fetchVaccinations = (familyId: string, childId: string): Promise<Vaccinations> =>
  api.request(path(familyId, childId), { schema: vaccinationsSchema });

export const vaccinationsKey = (familyId: string, childId: string) =>
  familyKey(familyId, 'vaccinations', childId);

export const useVaccinations = (familyId: string, childId: string, enabled = true) =>
  useQuery({
    queryKey: vaccinationsKey(familyId, childId),
    queryFn: () => fetchVaccinations(familyId, childId),
    enabled: enabled && Boolean(familyId),
  });

/** The last "mark everything" of this run of the app, to take it back as a whole. */
export interface Bulk {
  familyId: string;
  childId: string;
  ids: string[];
}
export const lastBulk = createValue<Bulk | null>(null);

/** After any change of marks: the lists, the coming events and the reminders follow. */
async function refresh(familyId: string, childId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: vaccinationsKey(familyId, childId) }),
    queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'upcoming', childId) }),
  ]);
  // Not awaited: saving must not wait for the notifications of the device.
  void planReminders(familyId);
}

/** What the server says the screen no longer shows truthfully. */
async function reconcile(familyId: string, childId: string, error: unknown): Promise<never> {
  if (error instanceof ApiError && error.code === 'CONSENT_REQUIRED') {
    await queryClient.invalidateQueries({ queryKey: consentsKey(familyId) });
  }
  if (error instanceof ApiError && ['CONFLICT', 'NOT_FOUND', 'VALIDATION'].includes(error.code)) {
    await refresh(familyId, childId);
  }
  throw error;
}

export async function setCalendar(
  familyId: string,
  childId: string,
  choice: { country: CalendarCountry; variant: CalendarVariant | null },
): Promise<void> {
  await api.request(`${path(familyId, childId)}/calendar`, {
    method: 'PUT',
    body: { country: choice.country, variant: choice.country === 'PL' ? choice.variant : null },
    schema: z.object({}),
  });
  await refreshChildren(familyId);
  await refresh(familyId, childId);
}

export async function saveRecord(
  familyId: string,
  childId: string,
  body: object,
  recordId?: string,
): Promise<void> {
  const base = `${path(familyId, childId)}/records`;
  await api
    .request(recordId ? `${base}/${recordId}` : base, {
      method: recordId ? 'PATCH' : 'POST',
      body,
      schema: vaccineRecordSchema,
    })
    .catch((error: unknown) => reconcile(familyId, childId, error));
  await refresh(familyId, childId);
}

async function remove(familyId: string, childId: string, recordId: string): Promise<void> {
  try {
    await api.request(`${path(familyId, childId)}/records/${recordId}`, { method: 'DELETE' });
  } catch (error) {
    // Already gone is what was asked for.
    if (!(error instanceof ApiError && error.code === 'NOT_FOUND')) throw error;
  }
}

export async function deleteRecord(
  familyId: string,
  childId: string,
  recordId: string,
): Promise<void> {
  await remove(familyId, childId, recordId);
  await refresh(familyId, childId);
}

export async function markAll(
  familyId: string,
  childId: string,
  doseKeys: readonly string[],
): Promise<number> {
  const { records } = await api
    .request(`${path(familyId, childId)}/records/bulk`, {
      method: 'POST',
      body: { doseKeys },
      schema: vaccineRecordListSchema,
    })
    .catch((error: unknown) => reconcile(familyId, childId, error));
  lastBulk.set({ familyId, childId, ids: records.map((record) => record.id) });
  await refresh(familyId, childId);
  return records.length;
}

/** Removes what the last bulk mark created, and only that; a second try takes the rest. */
export async function undoBulk(bulk: Bulk): Promise<void> {
  const { familyId, childId } = bulk;
  const left = [...bulk.ids];
  try {
    while (left.length > 0) {
      await remove(familyId, childId, left[0]!);
      left.shift();
    }
    lastBulk.set(null);
  } catch (error) {
    lastBulk.set({ ...bulk, ids: left });
    throw error;
  } finally {
    await refresh(familyId, childId).catch(() => undefined);
  }
}
