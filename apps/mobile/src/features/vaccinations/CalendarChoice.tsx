import { CALENDAR_VARIANTS, type CalendarCountry, type CalendarVariant } from '@kp/shared';
import { useText } from '../../core/i18n/useText';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { SectionHeader } from '../../ui/SectionHeader';
import { Note } from '../child/ui';

export interface Choice {
  country: CalendarCountry;
  /** Null: not known yet, the separate vaccines are shown. */
  variant: CalendarVariant | null;
}

/** Country and, for Poland, the vaccine scheme, each with what it means. */
export function CalendarChoice({
  value,
  onChange,
}: {
  value: Choice | null;
  onChange: (choice: Choice) => void;
}) {
  const { t } = useText();
  return (
    <>
      <ListGroup choiceLabel={t('vaccinations:country')}>
        {(['UA', 'PL'] as const).map((country) => (
          <ListRow
            key={country}
            title={t(`vaccinations:country${country}`)}
            selected={value?.country === country}
            onPress={() =>
              onChange({ country, variant: value?.country === country ? value.variant : null })
            }
          />
        ))}
      </ListGroup>
      {value?.country === 'PL' ? (
        <>
          <SectionHeader title={t('vaccinations:variant')} />
          <Note>{t('vaccinations:variantText')}</Note>
          <ListGroup choiceLabel={t('vaccinations:variant')}>
            {CALENDAR_VARIANTS.map((variant) => (
              <ListRow
                key={variant}
                title={t(`vaccinations:variants.${variant}`)}
                subtitle={t(`vaccinations:variantHint.${variant}`)}
                selected={value.variant === variant}
                onPress={() => onChange({ country: 'PL', variant })}
              />
            ))}
            <ListRow
              title={t('vaccinations:variantUnknown')}
              subtitle={t('vaccinations:variantUnknownHint')}
              selected={value.variant === null}
              onPress={() => onChange({ country: 'PL', variant: null })}
            />
          </ListGroup>
        </>
      ) : null}
    </>
  );
}
