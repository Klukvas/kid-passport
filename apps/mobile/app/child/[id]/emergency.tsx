import { useLocalSearchParams } from 'expo-router';
import { CardScreen } from '../../../src/features/emergency/CardScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CardScreen childId={id} />;
}
