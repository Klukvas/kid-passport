import { type EmergencyCard, type EmergencyContact } from '@kp/shared';
import { useRouter } from 'expo-router';
import { Droplet, Pencil, Phone, Pill, WifiOff } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { formatDate } from '../../core/i18n/format';
import { spacing, useTheme } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { useFamily } from '../child/data';
import { bloodGroupLabel } from '../child/format';
import { Gate, Note } from '../child/ui';
import { callUrl, openUrl } from '../doctors/open';
import { AllergyCard } from '../health/AllergiesScreen';
import { useCard, useContacts } from './data';
import { LinkPanel } from './LinkPanel';

/** The card of a child: readable without a network, full or short as the server decided. */
export function CardScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const { family, query } = useFamily();
  const card = useCard(family?.familyId ?? '', childId);

  return (
    <Screen
      title={t('emergency:title')}
      {...(card.data ? { overline: card.data.firstName } : {})}
      back
    >
      <Gate queries={[family ? card : query]}>
        {() => (
          <>
            <CardContent familyId={family!.familyId} childId={childId} card={card.data!} />
            {family!.role === 'PARENT' ? (
              <LinkPanel familyId={family!.familyId} childId={childId} />
            ) : null}
          </>
        )}
      </Gate>
    </Screen>
  );
}

function CardContent({
  familyId,
  childId,
  card,
}: {
  familyId: string;
  childId: string;
  card: EmergencyCard;
}) {
  const { colors } = useTheme();
  const { t } = useText();
  const router = useRouter();
  const toast = useToast();
  const { family } = useFamily();
  const parent = family?.role === 'PARENT';
  const contacts = useContacts(familyId, parent);
  const own: Pick<EmergencyContact, 'name' | 'relationKey' | 'phone'>[] = card.contacts;
  const shown = parent
    ? (contacts.data?.filter((c) => c.childId === null || c.childId === childId) ?? own)
    : own;

  const call = (phone: string) =>
    void openUrl(callUrl(phone)).then(
      (opened) => opened || toast({ message: t('visits:doctors.cannotOpen'), tone: 'error' }),
    );
  const edit = (itemId?: string) =>
    router.push({ pathname: '/contact', params: { childId, ...(itemId ? { itemId } : {}) } });

  return (
    <>
      <SectionHeader title={t('emergency:allergies')} />
      {card.allergies.length ? (
        card.allergies.map((item, index) => <AllergyCard key={index} {...item} />)
      ) : (
        <Note>{t('emergency:noAllergies')}</Note>
      )}

      {card.view === 'full' ? (
        <ListGroup>
          <ListRow
            icon={Droplet}
            title={t('emergency:bloodGroup')}
            subtitle={card.bloodGroup ? bloodGroupLabel(card.bloodGroup) : t('states.notSpecified')}
          />
          <ListRow
            icon={Pill}
            title={t('emergency:medications')}
            subtitle={
              card.medications.length
                ? card.medications
                    .map((item) => [item.name, item.dosage].filter(Boolean).join(' · '))
                    .join('\n')
                : t('states.notSpecified')
            }
          />
        </ListGroup>
      ) : null}

      <SectionHeader title={t('emergency:contacts')} />
      {shown.length ? (
        <ListGroup>
          {shown.map((contact, index) => (
            <ListRow
              key={'id' in contact ? (contact as EmergencyContact).id : index}
              title={contact.name}
              subtitle={`${t(`emergency:relation.${contact.relationKey}`)} · ${contact.phone}`}
              trailing={
                <View style={styles.actions}>
                  <IconButton
                    label={t('emergency:call', { name: contact.name })}
                    icon={Phone}
                    onPress={() => call(contact.phone)}
                  />
                  {parent && 'id' in contact ? (
                    <IconButton
                      label={t('emergency:editContactNamed', { name: contact.name })}
                      icon={Pencil}
                      onPress={() => edit((contact as EmergencyContact).id)}
                    />
                  ) : null}
                </View>
              }
            />
          ))}
        </ListGroup>
      ) : (
        <Note>{t('emergency:noContacts')}</Note>
      )}
      {parent ? (
        <Button label={t('emergency:addContact')} variant="secondary" onPress={() => edit()} />
      ) : null}

      <View style={styles.offline}>
        <WifiOff size={20} color={colors.inkMuted} aria-hidden />
        <AppText variant="caption" color="inkMuted" style={styles.grow}>
          {t('emergency:worksOffline', { date: formatDate(card.updatedAt) })}
        </AppText>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row' },
  offline: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  grow: { flex: 1 },
});
