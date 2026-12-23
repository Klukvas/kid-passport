import { type Age, type BloodGroup } from '@kp/shared';
import { useText } from '../../core/i18n/useText';

export function useAge() {
  const { t } = useText();
  return ({ years, months }: Age): string => {
    if (years < 1) return t('children:months', { count: months });
    const inYears = t('children:years', { count: years });
    if (years >= 3 || months === 0) return inYears;
    return t('children:ageCombined', {
      years: inYears,
      months: t('children:months', { count: months }),
    });
  };
}

const ROMAN = { O: 'I', A: 'II', B: 'III', AB: 'IV' } as const;

/** "A+" as it is written in documents here: "A (II) Rh+". */
export function bloodGroupLabel(group: BloodGroup): string {
  const letters = group.slice(0, -1) as keyof typeof ROMAN;
  return `${letters} (${ROMAN[letters]}) Rh${group.slice(-1)}`;
}
