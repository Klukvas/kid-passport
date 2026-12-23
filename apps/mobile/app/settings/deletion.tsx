import { Trash2 } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function DeletionScreen() {
  const { t } = useText();
  return <Scaffold back icon={Trash2} title={t('screens.deletion')} />;
}
