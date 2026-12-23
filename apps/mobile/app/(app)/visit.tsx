import { useLocalSearchParams } from 'expo-router';
import { VisitFormScreen } from '../../src/features/visits/VisitFormScreen';

export default function Route() {
  const { childId, itemId } = useLocalSearchParams<{ childId: string; itemId?: string }>();
  return <VisitFormScreen childId={childId} itemId={itemId} />;
}
