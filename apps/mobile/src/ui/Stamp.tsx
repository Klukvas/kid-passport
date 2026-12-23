import { Check } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { formatDate } from '../core/i18n/format';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { ListGroup, ListRow } from './ListRow';

export interface StampRecord {
  id: string;
  name: string;
  /** `YYYY-MM-DD`, or null when the date is not known. */
  date: string | null;
}

/** Stable between renders: derived from the record id, from -4 to 4 degrees. */
export function stampTilt(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return (hash % 9) - 4;
}

function Stamp({ record, position }: { record: StampRecord; position: number }) {
  const { colors } = useTheme();
  const { t } = useText();
  const color = position % 2 === 0 ? 'primary' : 'stamp';
  const date = record.date
    ? formatDate(record.date, { day: '2-digit', month: '2-digit', year: 'numeric' })
    : t('states.dateNotGiven');
  return (
    <View
      accessible
      role="img"
      aria-label={t('card.stamp', { name: record.name, date })}
      style={[
        styles.stamp,
        { borderColor: colors[color], transform: [{ rotate: `${stampTilt(record.id)}deg` }] },
      ]}
    >
      <View style={[styles.inner, { borderColor: colors[color] }]}>
        <AppText variant="meta" color={color}>
          {t('card.done')}
        </AppText>
        <AppText variant="label" color={color} center>
          {record.name}
        </AppText>
        <AppText variant="caption" color={color}>
          {date}
        </AppText>
      </View>
    </View>
  );
}

/** A plain list takes over for large text, where stamps would not fit, and on request. */
export function StampList({
  records,
  plain = false,
}: {
  records: readonly StampRecord[];
  plain?: boolean;
}) {
  const { stacked } = useTheme();
  const { t } = useText();
  if (plain || stacked) {
    return (
      <ListGroup>
        {records.map((record) => (
          <ListRow
            key={record.id}
            icon={Check}
            title={record.name}
            subtitle={record.date ? formatDate(record.date) : t('states.dateNotGiven')}
          />
        ))}
      </ListGroup>
    );
  }
  return (
    <View style={styles.grid}>
      {records.map((record, position) => (
        <View key={record.id} style={styles.cell}>
          <Stamp record={record} position={position} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing[3] },
  cell: { width: '50%', paddingHorizontal: spacing[1] + 2 },
  stamp: { flex: 1, borderWidth: 2, borderRadius: radii.md, padding: 3 },
  inner: {
    flex: 1,
    minHeight: 88,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[2],
  },
});
