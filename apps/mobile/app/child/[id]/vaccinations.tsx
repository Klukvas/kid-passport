import { Syringe } from 'lucide-react-native';
import { useText } from '../../../src/core/i18n/useText';
import { Scaffold } from '../../../src/ui/Scaffold';

export default function VaccinationsScreen() {
  const { t } = useText();
  return <Scaffold back icon={Syringe} title={t('screens.vaccinations')} />;
}
