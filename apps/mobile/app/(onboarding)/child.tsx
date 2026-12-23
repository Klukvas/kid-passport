import { Baby } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function OnboardingChildScreen() {
  const { t } = useText();
  return <Scaffold back icon={Baby} title={t('onboarding:childTitle')} />;
}
