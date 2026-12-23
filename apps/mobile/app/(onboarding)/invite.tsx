import { Users } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function OnboardingInviteScreen() {
  const { t } = useText();
  return <Scaffold back icon={Users} title={t('onboarding:inviteTitle')} />;
}
