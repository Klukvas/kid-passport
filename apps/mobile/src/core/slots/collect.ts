import { type FeatureSlots, type Slot } from './types';

export function collectSlots<K extends keyof FeatureSlots>(
  features: readonly FeatureSlots[],
  point: K,
): NonNullable<FeatureSlots[K]> {
  const entries: Slot<never>[] = features.flatMap(
    (feature) => (feature[point] ?? []) as unknown as Slot<never>[],
  );
  const ids = new Set(entries.map((entry) => entry.id));
  if (ids.size !== entries.length) throw new Error(`Duplicate slot id in "${point}"`);
  return entries.sort((a, b) => a.order - b.order) as unknown as NonNullable<FeatureSlots[K]>;
}
