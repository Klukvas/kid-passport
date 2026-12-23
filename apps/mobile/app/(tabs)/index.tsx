import { useRouter } from 'expo-router';
import { BookOpen, Settings } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { brand } from '@kp/config';
import { useCurrentFamily, useFamilyName } from '../../src/core/session/useFamily';
import { slotsFor } from '../../src/core/slots/registry';
import { EmptyState } from '../../src/ui/EmptyState';
import { IconButton } from '../../src/ui/IconButton';
import { Screen } from '../../src/ui/Screen';

export default function HomeScreen() {
  const { t } = useText();
  const router = useRouter();
  const family = useCurrentFamily();
  const name = useFamilyName(family?.familyId);
  const slots = slotsFor('home');

  return (
    <Screen
      title={name ?? brand.name}
      bottomInset={false}
      headerAction={
        <IconButton
          label={t('settings:title')}
          icon={Settings}
          onPress={() => router.push('/settings')}
        />
      }
    >
      {family && slots.length > 0 ? (
        slots.map(({ id, Component }) => (
          <Component key={id} familyId={family.familyId} role={family.role} />
        ))
      ) : (
        <EmptyState
          icon={BookOpen}
          title={t('children:emptyTitle')}
          text={t('children:emptyText')}
          action={{ label: t('children:add'), onPress: () => router.push('/(onboarding)/child') }}
        />
      )}
    </Screen>
  );
}
