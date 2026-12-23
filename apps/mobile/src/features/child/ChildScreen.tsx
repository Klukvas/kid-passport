import { useRouter } from 'expo-router';
import { Pencil } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { slotsFor } from '../../core/slots/registry';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Screen } from '../../ui/Screen';
import { useChild, useFamily } from './data';
import { Gate } from './ui';
import { TriangleAlert } from 'lucide-react-native';

/** The child's passport: every section comes from a feature through the `child` slot. */
export function ChildScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { family, query } = useFamily();
  const { query: list, child } = useChild(family?.familyId, childId);

  return (
    <Screen
      title={t('screens.child')}
      back
      headerAction={
        family?.role === 'PARENT' && child ? (
          <IconButton
            label={t('children:edit')}
            icon={Pencil}
            onPress={() => router.push({ pathname: '/child-edit', params: { childId } })}
          />
        ) : null
      }
    >
      <Gate queries={[family ? list : query]}>
        {() =>
          family && child ? (
            slotsFor('child').map(({ id, Component }) => (
              <Component key={id} familyId={family.familyId} role={family.role} childId={childId} />
            ))
          ) : (
            <EmptyState icon={TriangleAlert} title={t('errors:NOT_FOUND')} />
          )
        }
      </Gate>
    </Screen>
  );
}
