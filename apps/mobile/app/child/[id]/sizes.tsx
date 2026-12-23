import { Ruler } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { Scaffold } from '../../../src/ui/Scaffold';

export default function SizesScreen() {
  const { t } = useText();
  return <Scaffold back icon={Ruler} title={t('screens.sizes')} />;
}
