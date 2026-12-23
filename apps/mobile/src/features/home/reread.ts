import { type Query, type QueryKey } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { queryClient } from '../../core/services';
import { refreshCards } from '../emergency/data';

/** What home shows of a child and the emergency card repeats. */
const ON_CARD: readonly unknown[] = ['children', 'allergies'];

/** How old an answer may be before a return to home asks again. */
const FRESH_MS = 30 * 1000;
/** Each read of a card is logged, so the saved one is renewed only now and then. */
export const CARD_FRESH_MS = 60 * 60 * 1000;

const onCard = (familyId: string) =>
  queryClient
    .getQueriesData({ queryKey: familyKey(familyId) })
    .filter(([key]) => ON_CARD.includes(key[2]));

/**
 * Whether to ask again. By the clock, not by the query's own mark: that one is set by a timer,
 * which does not run while the app is in the background.
 */
function due(query: Query, all: boolean): boolean {
  const resource = query.queryKey[2];
  if (resource === 'photo') return false;
  const age = Date.now() - query.state.dataUpdatedAt;
  if (resource === 'emergencyCard') return !all && age > CARD_FRESH_MS;
  return all || age > FRESH_MS;
}

/**
 * Reads again what home shows: on return only what has aged, on pull all of it. Emergency cards
 * keep their own pace unless something on them turns out to have changed.
 */
export async function reread(familyId: string, all: boolean): Promise<void> {
  const before = new Map(onCard(familyId).map(([key, data]) => [JSON.stringify(key), data]));
  const changed = (key: QueryKey, data: unknown) => {
    const old = before.get(JSON.stringify(key));
    // Equal answers keep the same object, so another one is a change.
    return old !== undefined && old !== data;
  };
  await Promise.all([
    queryClient.refetchQueries(
      { queryKey: ['me', 'access'], predicate: (query) => due(query, all) },
      { cancelRefetch: false },
    ),
    queryClient.refetchQueries(
      {
        queryKey: familyKey(familyId),
        type: 'active',
        predicate: (query) => due(query, all),
      },
      { cancelRefetch: false },
    ),
  ]);
  const altered = onCard(familyId).filter(([key, data]) => changed(key, data));
  if (altered.length === 0) return;
  const children = queryClient.getQueryData<{ id: string }[]>(familyKey(familyId, 'children'));
  const ids = altered.some(([key]) => key[2] === 'children')
    ? (children?.map((child) => child.id) ?? [])
    : altered.map(([key]) => key[3] as string);
  await refreshCards(familyId, ids);
}
