import { useLocalSearchParams } from 'expo-router';
import { VaccineScreen } from '../../src/features/vaccinations/VaccineScreen';

export default function Screen() {
  const target = useLocalSearchParams<{ childId: string; doseKey?: string; recordId?: string }>();
  return <VaccineScreen {...target} />;
}
