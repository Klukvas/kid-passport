import { FileText } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function DocumentsScreen() {
  const { t } = useText();
  return <Scaffold bottomInset={false} icon={FileText} title={t('screens.documents')} />;
}
