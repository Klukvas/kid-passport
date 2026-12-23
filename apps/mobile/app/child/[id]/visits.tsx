import { useLocalSearchParams } from 'expo-router';
import { VisitsScreen } from '../../../src/features/visits/VisitsScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VisitsScreen childId={id} />;
}
