import { useLocalSearchParams } from 'expo-router';
import { AllergiesScreen } from '../../../src/features/health/AllergiesScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AllergiesScreen childId={id} />;
}
