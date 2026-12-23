import { useLocalSearchParams } from 'expo-router';
import { RECORD_FIELDS, type RecordKind } from '../../src/features/health/records';
import { RecordScreen } from '../../src/features/health/RecordScreen';

export default function Route() {
  const { childId, kind, itemId } = useLocalSearchParams<{
    childId: string;
    kind: string;
    itemId?: string;
  }>();
  const known = (kind in RECORD_FIELDS ? kind : 'allergies') as RecordKind;
  return <RecordScreen familyId="" childId={childId} kind={known} itemId={itemId} />;
}
