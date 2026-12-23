import { Gift } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { Scaffold } from '../../../src/ui/Scaffold';

export default function GiftsScreen() {
  const { t } = useText();
  return <Scaffold back icon={Gift} title={t('screens.gifts')} />;
}
