import { useLocalSearchParams } from 'expo-router';
import { ChildScreen } from '../../../src/features/child/ChildScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ChildScreen childId={id} />;
}
