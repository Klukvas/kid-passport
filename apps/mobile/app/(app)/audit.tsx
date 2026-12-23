import { ScrollText } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function AuditScreen() {
  const { t } = useText();
  return <Scaffold back icon={ScrollText} title={t('screens.audit')} />;
}
