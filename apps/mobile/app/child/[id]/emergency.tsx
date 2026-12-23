import { ShieldAlert } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { Scaffold } from '../../../src/ui/Scaffold';

export default function EmergencyScreen() {
  const { t } = useText();
  return <Scaffold back icon={ShieldAlert} title={t('emergency:title')} />;
}
