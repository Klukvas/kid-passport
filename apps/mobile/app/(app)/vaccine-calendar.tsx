import { useLocalSearchParams } from 'expo-router';
import { VaccineCalendarScreen } from '../../src/features/vaccinations/CalendarScreen';

export default function Screen() {
  const { childId } = useLocalSearchParams<{ childId: string }>();
  return <VaccineCalendarScreen childId={childId} />;
}
