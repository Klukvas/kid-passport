import { useLocalSearchParams } from 'expo-router';
import { ContactFormScreen } from '../../src/features/emergency/ContactFormScreen';

export default function Route() {
  const { childId, itemId } = useLocalSearchParams<{ childId: string; itemId?: string }>();
  return <ContactFormScreen childId={childId} itemId={itemId} />;
}
