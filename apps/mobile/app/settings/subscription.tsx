import { Ticket } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function SubscriptionScreen() {
  const { t } = useText();
  return <Scaffold back icon={Ticket} title={t('screens.plan')} />;
}
