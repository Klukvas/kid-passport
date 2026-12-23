import { ChevronRight, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText, Heading } from './AppText';
import { Badge } from './Badge';
import { coverTone } from './coverTones';
import { shadow } from './elevation';
import { PhotoWindow } from './PhotoWindow';
import { Skeleton } from './Skeleton';
import { Touchable } from './Touchable';

/** Lower than for titles: a 19 letter surname has to fit a cover on a 375 pt phone.
 * The text next to a name follows it, otherwise it would outgrow the name. */
const NAME_CAP = 1.4;

export interface CoverBadge {
  label: string;
  /** Allergies and other things to notice. */
  warning?: boolean;
  icon?: LucideIcon;
}

export interface ChildCoverProps {
  name: string;
  /** Translated, for example "6 years". */
  age: string;
  /** Index among the family's children by creation date. */
  position: number;
  photoUri?: string | null;
  badges?: readonly CoverBadge[];
  readOnly?: boolean;
  onPress: () => void;
}

export function ChildCoverCard({
  name,
  age,
  position,
  photoUri,
  badges = [],
  readOnly = false,
  onPress,
}: ChildCoverProps) {
  const { colors, scheme, stacked } = useTheme();
  const { t } = useText();
  const tone = coverTone(position, scheme);
  const label = [name, age, ...badges.map((badge) => badge.label)];
  if (readOnly) label.push(t('states.readOnly'));

  return (
    <Touchable
      role="button"
      aria-label={label.join(', ')}
      onPress={onPress}
      style={[styles.booklet, { backgroundColor: colors[tone.face] }, shadow(2, scheme)]}
    >
      <View aria-hidden style={[styles.spine, { backgroundColor: colors[tone.spine] }]} />
      <View style={styles.face}>
        <View style={styles.top}>
          <AppText variant="meta" color={tone.ink} style={styles.grow}>
            {t('children:overline')}
          </AppText>
          <ChevronRight size={20} color={colors[tone.ink]} aria-hidden />
        </View>
        <View style={stacked ? styles.column : styles.row}>
          <PhotoWindow name={name} photoUri={photoUri} />
          <View style={stacked ? styles.stretch : styles.grow}>
            <AppText variant="heading" color={tone.ink} maxFontSizeMultiplier={NAME_CAP}>
              {name}
            </AppText>
            <AppText variant="label" color={tone.ink} maxFontSizeMultiplier={NAME_CAP}>
              {age}
            </AppText>
          </View>
        </View>
        {badges.length > 0 || readOnly ? (
          <>
            <View aria-hidden style={[styles.perforation, { borderColor: colors[tone.ink] }]} />
            <View style={styles.badges}>
              {badges.map((badge) =>
                badge.warning ? (
                  // The ring keeps the accent pill visible on an accent cover.
                  <View
                    key={badge.label}
                    style={[
                      styles.ring,
                      { borderColor: tone.face === 'accent' ? colors[tone.ink] : 'transparent' },
                    ]}
                  >
                    <Badge label={badge.label} variant="warn" icon={badge.icon ?? TriangleAlert} />
                  </View>
                ) : (
                  <Badge
                    key={badge.label}
                    label={badge.label}
                    variant="outline"
                    onColor={tone.ink}
                    icon={badge.icon}
                  />
                ),
              )}
              {readOnly ? (
                <Badge label={t('states.readOnly')} variant="outline" onColor={tone.ink} />
              ) : null}
            </View>
          </>
        ) : null}
      </View>
    </Touchable>
  );
}

/** The same geometry as the cover, while children load. */
export function ChildCoverSkeleton() {
  return <Skeleton height={188} />;
}

export function ChildDataPage({
  name,
  position,
  photoUri,
  fields,
}: {
  name: string;
  position: number;
  photoUri?: string | null;
  fields: readonly { label: string; value: string }[];
}) {
  const { colors, scheme, stacked } = useTheme();
  const tone = coverTone(position, scheme);
  return (
    <View style={[styles.page, { backgroundColor: colors.surface }, shadow(2, scheme)]}>
      <View
        style={[
          styles.band,
          stacked ? styles.column : styles.row,
          { backgroundColor: colors[tone.face], borderBottomColor: colors[tone.spine] },
        ]}
      >
        <PhotoWindow name={name} photoUri={photoUri} large />
        <Heading
          variant="heading"
          color={tone.ink}
          maxFontSizeMultiplier={NAME_CAP}
          style={stacked ? styles.stretch : styles.grow}
        >
          {name}
        </Heading>
      </View>
      <View style={styles.fields}>
        {fields.map((field) => (
          <View
            key={field.label}
            accessible
            style={[styles.field, { borderColor: colors.line, width: stacked ? '100%' : '50%' }]}
          >
            <AppText variant="meta" color="inkMuted">
              {field.label}
            </AppText>
            <AppText variant="bodyStrong" maxFontSizeMultiplier={NAME_CAP}>
              {field.value}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  booklet: {
    flexDirection: 'row',
    borderTopLeftRadius: radii.sm,
    borderBottomLeftRadius: radii.sm,
    borderTopRightRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
  },
  spine: { width: 14, borderTopLeftRadius: radii.sm, borderBottomLeftRadius: radii.sm },
  face: { flex: 1, minWidth: 0, padding: spacing[4], gap: spacing[3] },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  column: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing[3] },
  grow: { flex: 1, minWidth: 0 },
  // Without a width a long surname would not break and would be cut off.
  stretch: { alignSelf: 'stretch' },
  perforation: {
    borderTopWidth: 2,
    borderStyle: 'dashed',
    opacity: 0.35,
    marginHorizontal: -spacing[4],
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  ring: { borderWidth: 1, borderRadius: radii.pill, maxWidth: '100%' },
  page: { borderRadius: radii.lg, overflow: 'hidden' },
  band: { padding: spacing[4], borderBottomWidth: 6 },
  fields: { flexDirection: 'row', flexWrap: 'wrap' },
  field: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
  },
});
