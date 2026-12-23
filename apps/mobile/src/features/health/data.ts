import {
  allergyListSchema,
  conditionListSchema,
  medicationListSchema,
  type Allergy,
  type Condition,
  type Medication,
} from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api } from '../../core/services';
import { childPath } from '../child/data';

export type ListKind = 'allergies' | 'medications' | 'conditions';
export type HealthItem = Allergy | Medication | Condition;

const fetchers = {
  allergies: async (path: string): Promise<Allergy[]> =>
    (await api.request(`${path}/allergies`, { schema: allergyListSchema })).allergies,
  medications: async (path: string): Promise<Medication[]> =>
    (await api.request(`${path}/medications`, { schema: medicationListSchema })).medications,
  conditions: async (path: string): Promise<Condition[]> =>
    (await api.request(`${path}/conditions`, { schema: conditionListSchema })).conditions,
};

export const healthKey = (familyId: string, kind: ListKind, childId: string) =>
  familyKey(familyId, kind, childId);

export const allergiesQuery = (familyId: string, childId: string) => ({
  queryKey: healthKey(familyId, 'allergies', childId),
  queryFn: () => fetchers.allergies(childPath(familyId, childId)),
});

export const useAllergies = (familyId: string, childId: string, enabled = true) =>
  useQuery({ ...allergiesQuery(familyId, childId), enabled: enabled && Boolean(familyId) });

export const useMedications = (familyId: string, childId: string, enabled = true) =>
  useQuery({
    queryKey: healthKey(familyId, 'medications', childId),
    queryFn: () => fetchers.medications(childPath(familyId, childId)),
    enabled: enabled && Boolean(familyId),
  });

export const useConditions = (familyId: string, childId: string, enabled = true) =>
  useQuery({
    queryKey: healthKey(familyId, 'conditions', childId),
    queryFn: () => fetchers.conditions(childPath(familyId, childId)),
    enabled: enabled && Boolean(familyId),
  });
