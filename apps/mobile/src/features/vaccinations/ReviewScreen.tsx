import { type CalendarItem } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { useChild, useFamily } from '../child/data';
import { Gate, NoAccess, Note } from '../child/ui';
import { useVaccinations } from './data';
import { ReviewList, useReview } from './Review';

export function VaccineReviewScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const vaccinations = useVaccinations(id, childId, parent);
  const title = t('vaccinations:reviewTitle');
  const overline = child ? { overline: child.firstName } : {};

  if (family && parent && child?.writable && vaccinations.data) {
    return (
      <Review
        familyId={id}
        childId={childId}
        items={vaccinations.data.items}
        name={child.firstName}
      />
    );
  }
  return (
    <Screen title={title} {...overline} back>
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={[family ? vaccinations : query]}>
          {() => <Note>{t('vaccinations:readOnly')}</Note>}
        </Gate>
      )}
    </Screen>
  );
}

function Review({
  familyId,
  childId,
  items,
  name,
}: {
  familyId: string;
  childId: string;
  items: CalendarItem[];
  name: string;
}) {
  const { t } = useText();
  const router = useRouter();
  // The list must not empty itself while the marks it made come back.
  const [shown] = useState(items);
  const review = useReview({
    familyId,
    childId,
    items: shown,
    onDone: () => router.back(),
  });
  return (
    <Screen
      title={t('vaccinations:reviewTitle')}
      overline={name}
      back
      footer={
        review.listed.length > 0 ? (
          <Button
            label={t('vaccinations:confirm', { count: review.count })}
            disabled={!review.ready || review.count === 0}
            loading={review.pending}
            loadingLabel={t('states.saving')}
            onPress={review.confirm}
          />
        ) : null
      }
    >
      <ReviewList review={review} />
    </Screen>
  );
}
