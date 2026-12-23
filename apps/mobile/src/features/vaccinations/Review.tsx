import { type CalendarItem } from '@kp/shared';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Checkbox } from '../../ui/Checkbox';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { useFieldErrors, useSubmit } from '../child/forms';
import { FormError, Note } from '../child/ui';
import { useConsentGate } from '../health/consent';
import { lastBulk, markAll } from './data';
import { reviewable, tickedAtStart } from './model';
import { useItemText } from './text';
import { useUndo } from './useUndo';

/** The server takes this many marks at once; a calendar has fewer items. */
const MAX_AT_ONCE = 200;

/** What "mark everything up to today" would mark, item by item, before anything is written. */
export function useReview({
  familyId,
  childId,
  items,
  onDone,
}: {
  familyId: string;
  childId: string;
  items: readonly CalendarItem[];
  onDone: () => void;
}) {
  const { t } = useText();
  const toast = useToast();
  const undo = useUndo();
  const consent = useConsentGate(familyId);
  const listed = reviewable(items);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const initial = new Set(tickedAtStart(listed));
  const ticked = listed
    .filter((item) => changed[item.doseKey] ?? initial.has(item.doseKey))
    .map((item) => item.doseKey)
    .slice(0, MAX_AT_ONCE);
  const save = useSubmit(
    async (doseKeys: string[]) => {
      await consent.ensure();
      return markAll(familyId, childId, doseKeys);
    },
    (count) => {
      const bulk = lastBulk.get();
      toast({
        message: t('vaccinations:bulkDone', { count }),
        ...(bulk && count > 0
          ? { action: { label: t('vaccinations:undo'), onPress: () => void undo(bulk) } }
          : {}),
      });
      onDone();
    },
  );
  const errors = useFieldErrors(save.error);
  return {
    listed,
    count: ticked.length,
    ready: consent.granted !== undefined,
    pending: save.pending,
    isTicked: (key: string) => ticked.includes(key),
    tick: (key: string, value: boolean) => setChanged((before) => ({ ...before, [key]: value })),
    consent: consent.block,
    error: errors.formError([]),
    confirm() {
      if (!consent.allowed()) return;
      save.submit(ticked);
    },
  };
}

export function ReviewList({ review }: { review: ReturnType<typeof useReview> }) {
  const { t } = useText();
  const text = useItemText();
  if (review.listed.length === 0) return <Note>{t('vaccinations:reviewEmpty')}</Note>;
  const groups = [
    { key: 'current', title: t('vaccinations:reviewCurrent') },
    { key: 'earlier', title: t('vaccinations:reviewEarlier') },
  ] as const;
  return (
    <>
      <Note>{t('vaccinations:reviewText')}</Note>
      {review.consent}
      <FormError message={review.error} />
      {groups.map((group) => {
        const items = review.listed.filter((item) => item.state === group.key);
        if (items.length === 0) return null;
        return [
          <SectionHeader key={group.key} title={group.title} />,
          ...items.map((item) => (
            <Checkbox
              key={item.doseKey}
              label={text.name(item)}
              description={text.period(item) ?? ''}
              checked={review.isTicked(item.doseKey)}
              onChange={(value) => review.tick(item.doseKey, value)}
            />
          )),
        ];
      })}
    </>
  );
}
