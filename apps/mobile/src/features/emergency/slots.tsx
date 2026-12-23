import { useRouter } from 'expo-router';
import { ShieldAlert } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { type ChildContext, type FeatureSlots } from '../../core/slots/types';
import { Button } from '../../ui/Button';

function EmergencyEntry({ childId }: ChildContext) {
  const { t } = useText();
  const router = useRouter();
  return (
    <Button
      label={t('emergency:title')}
      icon={ShieldAlert}
      variant="dangerFilled"
      onPress={() => router.push(`/child/${childId}/emergency`)}
    />
  );
}

export const slots: FeatureSlots = {
  child: [{ id: 'emergency', order: 20, Component: EmergencyEntry }],
};
