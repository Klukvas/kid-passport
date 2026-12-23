import { useLocalSearchParams } from 'expo-router';
import { VaccinationsScreen } from '../../../src/features/vaccinations/VaccinationsScreen';

export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VaccinationsScreen childId={id} />;
}
