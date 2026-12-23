import { CalendarDays } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function CalendarScreen() {
  const { t } = useText();
  return <Scaffold bottomInset={false} icon={CalendarDays} title={t('screens.calendar')} />;
}
