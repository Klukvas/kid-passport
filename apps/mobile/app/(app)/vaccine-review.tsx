import { useLocalSearchParams } from 'expo-router';
import { VaccineReviewScreen } from '../../src/features/vaccinations/ReviewScreen';

export default function Screen() {
  const { childId } = useLocalSearchParams<{ childId: string }>();
  return <VaccineReviewScreen childId={childId} />;
}
