import { Syringe } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function OnboardingVaccinationsScreen() {
  const { t } = useText();
  return <Scaffold back icon={Syringe} title={t('onboarding:vaccinationsTitle')} />;
}
