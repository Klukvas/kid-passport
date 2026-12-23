import {
  createAllergySchema,
  createConditionSchema,
  createMedicationSchema,
  putBloodGroupSchema,
  putNotesSchema,
} from '@kp/shared';
import { familyKey } from '../../core/access/persist';
import { api, queryClient } from '../../core/services';
import { childPath } from '../child/data';
import { refreshCards } from '../emergency/data';
import { healthKey, type ListKind } from './data';

export type RecordKind = ListKind | 'bloodGroup' | 'notes';

export const RECORD_FIELDS = {
  allergies: ['allergen', 'reaction', 'action'],
  medications: ['name', 'dosage', 'note'],
  conditions: ['text'],
  bloodGroup: ['bloodGroup'],
  notes: ['notes'],
} as const;

export const RECORD_SCHEMAS = {
  allergies: createAllergySchema,
  medications: createMedicationSchema,
  conditions: createConditionSchema,
  bloodGroup: putBloodGroupSchema,
  notes: putNotesSchema,
} as const;

/** Blood group and notes are single values of the child; the rest are lists. */
export const isList = (kind: RecordKind): kind is ListKind =>
  kind !== 'bloodGroup' && kind !== 'notes';

export interface RecordTarget {
  familyId: string;
  childId: string;
  kind: RecordKind;
  itemId?: string | undefined;
}

async function refresh({ familyId, childId, kind }: RecordTarget): Promise<void> {
  const queryKey = isList(kind)
    ? healthKey(familyId, kind, childId)
    : familyKey(familyId, 'children');
  await queryClient.invalidateQueries({ queryKey });
  void refreshCards(familyId, [childId]);
}

const path = ({ familyId, childId, kind }: RecordTarget) =>
  `${childPath(familyId, childId)}/${kind === 'bloodGroup' ? 'blood-group' : kind}`;

export async function saveRecord(target: RecordTarget, body: object): Promise<void> {
  const { kind, itemId } = target;
  await api.request(itemId ? `${path(target)}/${itemId}` : path(target), {
    method: !isList(kind) ? 'PUT' : itemId ? 'PATCH' : 'POST',
    body,
  });
  await refresh(target);
}

export async function deleteRecord(target: RecordTarget): Promise<void> {
  await api.request(`${path(target)}/${target.itemId}`, { method: 'DELETE' });
  await refresh(target);
}
