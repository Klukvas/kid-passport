import { useLocalSearchParams } from 'expo-router';
import { EditChildScreen } from '../../src/features/child/EditChildScreen';

export default function Route() {
  const { childId } = useLocalSearchParams<{ childId: string }>();
  return <EditChildScreen childId={childId} />;
}
