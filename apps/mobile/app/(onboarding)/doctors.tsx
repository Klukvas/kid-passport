import { Stethoscope } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function OnboardingDoctorsScreen() {
  const { t } = useText();
  return <Scaffold back icon={Stethoscope} title={t('onboarding:doctorsTitle')} />;
}
