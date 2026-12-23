import { useRouter } from 'expo-router';
import { HeartPulse, TriangleAlert } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { type ChildContext } from '../../core/slots/types';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { useAllergies } from './data';

export function AllergiesRow({ familyId, childId }: ChildContext) {
  const { t } = useText();
  const router = useRouter();
  const { data } = useAllergies(familyId, childId);
  return (
    <ListGroup>
      <ListRow
        icon={TriangleAlert}
        attention={Boolean(data?.length)}
        title={t('health:allergies.title')}
        {...(data
          ? {
              subtitle: data.length
                ? data.map((item) => item.allergen).join(' · ')
                : t('health:allergies.empty'),
            }
          : {})}
        onPress={() => router.push(`/child/${childId}/allergies`)}
      />
    </ListGroup>
  );
}

export function HealthRow({ role, childId }: ChildContext) {
  const { t } = useText();
  const router = useRouter();
  // Roles that may not see a section get no locked teaser for it.
  if (role !== 'PARENT') return null;
  return (
    <ListGroup>
      <ListRow
        icon={HeartPulse}
        title={t('health:title')}
        subtitle={t('health:hint')}
        onPress={() => router.push(`/child/${childId}/health`)}
      />
    </ListGroup>
  );
}
