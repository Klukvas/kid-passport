import { useLocalSearchParams } from 'expo-router';
import { HealthScreen } from '../../../src/features/health/HealthScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HealthScreen childId={id} />;
}
