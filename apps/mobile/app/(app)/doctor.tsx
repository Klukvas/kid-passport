import { useLocalSearchParams } from 'expo-router';
import { DoctorFormScreen } from '../../src/features/doctors/DoctorFormScreen';

export default function Route() {
  const { itemId } = useLocalSearchParams<{ itemId?: string }>();
  return <DoctorFormScreen itemId={itemId} />;
}
