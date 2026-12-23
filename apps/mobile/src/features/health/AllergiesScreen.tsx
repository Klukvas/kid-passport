import { can, type Allergy } from '@kp/shared';
import { useRouter } from 'expo-router';
import { TriangleAlert } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { radii, spacing, useTheme } from '../../core/theme';
import { AppText, Heading } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Screen } from '../../ui/Screen';
import { isDetail, useChild, useFamily } from '../child/data';
import { Gate, Note } from '../child/ui';
import { useAllergies } from './data';

/** An allergy with the instructions, always attributed to the parents. */
export function AllergyCard({
  allergen,
  reaction,
  action,
  onEdit,
}: {
  allergen: string;
  reaction: string | null;
  action: string | null;
  onEdit?: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useText();
  return (
    <View style={[styles.card, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
      <Heading variant="heading" color="onAccentSoft">
        {allergen}
      </Heading>
      {reaction ? (
        <AppText color="onAccentSoft">{t('health:reactionLine', { text: reaction })}</AppText>
      ) : null}
      {action ? (
        <View accessible>
          <AppText variant="label" color="onAccentSoft">
            {t('health:parentWords')}
          </AppText>
          <AppText color="onAccentSoft">{action}</AppText>
        </View>
      ) : null}
      {onEdit ? (
        <Button
          label={t('actions.edit')}
          accessibilityLabel={t('health:editNamed', { name: allergen })}
          variant="secondary"
          onPress={onEdit}
        />
      ) : null}
    </View>
  );
}

export function AllergiesScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { family, query } = useFamily();
  const { child } = useChild(family?.familyId, childId);
  const allergies = useAllergies(family?.familyId ?? '', childId);
  const writable = family !== null && can(family, 'allergies.write') && child?.status === 'ACTIVE';
  const open = (item?: Allergy) =>
    router.push({
      pathname: '/record',
      params: { childId, kind: 'allergies', ...(item ? { itemId: item.id } : {}) },
    });
  const add = { label: t('health:allergies.add'), onPress: () => open() };

  return (
    <Screen
      title={t('health:allergies.title')}
      {...(child ? { overline: child.firstName } : {})}
      back
      footer={
        writable && allergies.data?.length ? (
          <Button label={add.label} onPress={add.onPress} />
        ) : null
      }
    >
      <Gate queries={[family ? allergies : query]}>
        {() =>
          allergies.data?.length ? (
            allergies.data.map((item) => (
              <AllergyCard
                key={item.id}
                allergen={item.allergen}
                reaction={item.reaction}
                action={item.action}
                {...(writable ? { onEdit: () => open(item) } : {})}
              />
            ))
          ) : (
            <EmptyState
              icon={TriangleAlert}
              title={t('health:allergies.empty')}
              {...(writable ? { text: t('onboarding:allergiesHint'), action: add } : {})}
            />
          )
        }
      </Gate>
      {child && isDetail(child) && child.status !== 'ACTIVE' ? (
        <Note>{t('children:readOnlyHint')}</Note>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1.5, borderRadius: radii.lg, padding: spacing[4], gap: spacing[2] },
});
