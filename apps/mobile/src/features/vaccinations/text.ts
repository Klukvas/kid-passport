import { type CalendarItem, type VaccineRecord, type Vaccinations } from '@kp/shared';
import { formatDate } from '../../core/i18n/format';
import { useText } from '../../core/i18n/useText';

type Disease = keyof (typeof import('@kp/shared'))['resources']['en']['vaccinations']['disease'];
type Named = Pick<CalendarItem, 'disease' | 'dose' | 'booster'>;

/** Names and dates of calendar items, in one place so that every screen says the same. */
export function useItemText() {
  const { t } = useText();
  const disease = (key: string) => t(`vaccinations:disease.${key as Disease}`);
  const dose = ({ dose: number, booster }: Named) =>
    number !== null
      ? t('vaccinations:dose', { number })
      : booster !== null
        ? t('vaccinations:booster')
        : null;
  const name = (item: Named) => [disease(item.disease), dose(item)].filter(Boolean).join(', ');
  /** The period the calendar plans it in; null when it gives no age. */
  const period = ({ from, to }: { from: string | null; to: string | null }) => {
    if (!from) return null;
    if (!to) return t('vaccinations:fromDate', { from: formatDate(from) });
    return from === to
      ? formatDate(from)
      : t('vaccinations:window', { from: formatDate(from), to: formatDate(to) });
  };
  const done = (record: VaccineRecord) =>
    record.doneOn
      ? t('vaccinations:doneWithDate', { date: formatDate(record.doneOn) })
      : t('vaccinations:doneNoDate');
  return { disease, dose, name, period, done };
}

export const countryOf = (view: Vaccinations) => view.calendar?.country ?? null;
