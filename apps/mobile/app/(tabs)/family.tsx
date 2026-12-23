import { Users } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function FamilyScreen() {
  const { t } = useText();
  return <Scaffold bottomInset={false} icon={Users} title={t('screens.family')} />;
}
