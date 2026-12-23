import { useLocalSearchParams } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { useCurrentFamily } from '../../../src/core/session/useFamily';
import { slotsFor } from '../../../src/core/slots/registry';
import { EmptyState } from '../../../src/ui/EmptyState';
import { Screen } from '../../../src/ui/Screen';

export default function ChildScreen() {
  const { t } = useText();
  const { id } = useLocalSearchParams<{ id: string }>();
  const family = useCurrentFamily();
  const slots = slotsFor('child');

  return (
    <Screen title={t('screens.child')} back>
      {family && slots.length > 0 ? (
        slots.map(({ id: slot, Component }) => (
          <Component key={slot} familyId={family.familyId} role={family.role} childId={id} />
        ))
      ) : (
        <EmptyState icon={BookOpen} title={t('states.notReady')} />
      )}
    </Screen>
  );
}
