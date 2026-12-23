import { CalendarDays } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { Scaffold } from '../../../src/ui/Scaffold';

export default function ActivitiesScreen() {
  const { t } = useText();
  return <Scaffold back icon={CalendarDays} title={t('screens.activities')} />;
}
