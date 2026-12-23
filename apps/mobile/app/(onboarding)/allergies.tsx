import { TriangleAlert } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { Scaffold } from '../../src/ui/Scaffold';

export default function OnboardingAllergiesScreen() {
  const { t } = useText();
  return <Scaffold back icon={TriangleAlert} title={t('onboarding:allergiesTitle')} />;
}
