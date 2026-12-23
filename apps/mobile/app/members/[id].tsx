import { User } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function MemberScreen() {
  const { t } = useText();
  return <Scaffold back icon={User} title={t('screens.member')} />;
}
