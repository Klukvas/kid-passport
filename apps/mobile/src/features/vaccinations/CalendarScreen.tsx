import { useRouter } from 'expo-router';
import { useText } from '../../core/i18n/useText';
import { Screen } from '../../ui/Screen';
import { useToast } from '../../ui/Toast';
import { useChild, useFamily } from '../child/data';
import { Gate, NoAccess, Note } from '../child/ui';
import { CalendarChoiceForm } from './CalendarForm';
import { useVaccinations } from './data';

/** Changing the country or the scheme later; marks stay. */
export function VaccineCalendarScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const vaccinations = useVaccinations(id, childId, parent);
  const calendar = vaccinations.data?.calendar;

  return (
    <Screen
      title={t('vaccinations:chooseTitle')}
      {...(child ? { overline: child.firstName } : {})}
      back
    >
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={[family ? vaccinations : query]}>
          {() =>
            child && !child.writable ? (
              <Note>{t('vaccinations:readOnly')}</Note>
            ) : (
              <CalendarChoiceForm
                familyId={id}
                childId={childId}
                current={
                  calendar
                    ? {
                        country: calendar.country,
                        variant: calendar.variantChosen ? calendar.variant : null,
                      }
                    : null
                }
                onSaved={() => {
                  toast({ message: t('states.saved') });
                  router.back();
                }}
              />
            )
          }
        </Gate>
      )}
    </Screen>
  );
}
