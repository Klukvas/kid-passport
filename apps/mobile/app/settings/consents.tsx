import { ShieldCheck } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function ConsentsScreen() {
  const { t } = useText();
  return <Scaffold back icon={ShieldCheck} title={t('consents:title')} />;
}
