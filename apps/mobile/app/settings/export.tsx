import { Download } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function ExportScreen() {
  const { t } = useText();
  return <Scaffold back icon={Download} title={t('screens.export')} />;
}
