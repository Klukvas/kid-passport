import { type MeAccess, type Role } from '@kp/shared';
import { type Href } from 'expo-router';

/**
 * Where a tapped reminder leads, or null when this person has no business there any more.
 * The payload of a push names no child, so it leads to the calendar.
 */
export function tapTarget(
  data: Record<string, unknown>,
  families: readonly Pick<MeAccess['families'][number], 'familyId' | 'role'>[],
  childIds: readonly string[],
): Href | null {
  if (data.type !== 'reminder') return null;
  // Screens show the first family only.
  const [family] = families;
  if (!family || family.familyId !== data.familyId) return null;
  const role: Role = family.role;
  if (role === 'RELATIVE') return null;
  const childId = typeof data.childId === 'string' ? data.childId : null;
  if (!childId || role !== 'PARENT' || !childIds.includes(childId)) return '/calendar';
  return `/child/${childId}/${data.kind === 'VISIT' ? 'visits' : 'vaccinations'}`;
}
