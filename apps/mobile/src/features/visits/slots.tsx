import { useRouter } from 'expo-router';
import { Stethoscope } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { type ChildContext, type FeatureSlots } from '../../core/slots/types';
import { ListGroup, ListRow } from '../../ui/ListRow';

function VisitsRow({ role, childId }: ChildContext) {
  const { t } = useText();
  const router = useRouter();
  if (role !== 'PARENT') return null;
  return (
    <ListGroup>
      <ListRow
        icon={Stethoscope}
        title={t('visits:section')}
        subtitle={t('visits:sectionHint')}
        onPress={() => router.push(`/child/${childId}/visits`)}
      />
    </ListGroup>
  );
}

export const slots: FeatureSlots = {
  child: [{ id: 'visits', order: 50, Component: VisitsRow }],
};
