import { useRouter } from 'expo-router';
import { Syringe } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { type ChildContext, type FeatureSlots } from '../../core/slots/types';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { CalendarEvents } from '../calendar/CalendarEvents';
import { HomeEvents } from '../calendar/HomeEvents';
import { CalendarChoice } from './CalendarChoice';

function VaccinationsRow({ role, childId }: ChildContext) {
  const { t } = useText();
  const router = useRouter();
  if (role !== 'PARENT') return null;
  return (
    <ListGroup>
      <ListRow
        icon={Syringe}
        title={t('vaccinations:title')}
        subtitle={t('vaccinations:rowHint')}
        onPress={() => router.push(`/child/${childId}/vaccinations`)}
      />
    </ListGroup>
  );
}

export const slots: FeatureSlots = {
  child: [{ id: 'vaccinations', order: 40, Component: VaccinationsRow }],
  calendar: [{ id: 'events', order: 10, Component: CalendarEvents }],
  home: [{ id: 'calendar-events', order: 10, Component: HomeEvents }],
  // The entry puts the step into onboarding. Its route renders the whole screen, which cannot be
  // imported here: the onboarding screen depends on the registry that reads this file.
  onboarding: [
    {
      id: 'vaccinations',
      order: 10,
      step: 'vaccinations',
      Component: () => <CalendarChoice value={null} onChange={() => undefined} />,
    },
  ],
};
