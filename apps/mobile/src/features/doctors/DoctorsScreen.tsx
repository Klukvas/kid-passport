import { type Doctor } from '@kp/shared';
import { useRouter } from 'expo-router';
import { MapPin, Pencil, Phone, Stethoscope } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { radii, spacing, useTheme } from '../../core/theme';
import { AppText, Heading } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { shadow } from '../../ui/elevation';
import { EmptyState } from '../../ui/EmptyState';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { useFamily } from '../child/data';
import { Gate, NoAccess } from '../child/ui';
import { useDoctors } from './data';
import { callUrl, mapUrl, openUrl } from './open';

function DoctorCard({ doctor, onEdit }: { doctor: Doctor; onEdit?: () => void }) {
  const { colors, scheme } = useTheme();
  const { t } = useText();
  const toast = useToast();
  const open = (url: string) =>
    void openUrl(url).then(
      (opened) => opened || toast({ message: t('visits:doctors.cannotOpen'), tone: 'error' }),
    );
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, shadow(1, scheme)]}>
      <View>
        <Heading variant="heading">{doctor.name}</Heading>
        {[doctor.specialty, doctor.clinic, doctor.address].filter(Boolean).map((line) => (
          <AppText key={line} variant="label" color="inkMuted">
            {line}
          </AppText>
        ))}
      </View>
      {doctor.phone ? (
        <Button
          label={t('visits:doctors.callShort')}
          accessibilityLabel={t('visits:doctors.call', { name: doctor.name })}
          icon={Phone}
          variant="secondary"
          onPress={() => open(callUrl(doctor.phone!))}
        />
      ) : null}
      {doctor.address ? (
        <Button
          label={t('visits:doctors.openAddress')}
          icon={MapPin}
          variant="secondary"
          onPress={() => open(mapUrl(doctor.address!))}
        />
      ) : null}
      {onEdit ? (
        <Button
          label={t('actions.edit')}
          accessibilityLabel={t('visits:doctors.editNamed', { name: doctor.name })}
          icon={Pencil}
          variant="ghost"
          onPress={onEdit}
        />
      ) : null}
    </View>
  );
}

export function DoctorsScreen() {
  const { t } = useText();
  const router = useRouter();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const doctors = useDoctors(family?.familyId ?? '', parent);
  const current = doctors.data?.filter((doctor) => !doctor.archived) ?? [];
  const archived = doctors.data?.filter((doctor) => doctor.archived) ?? [];
  const add = { label: t('visits:doctors.add'), onPress: () => router.push('/doctor') };

  return (
    <Screen
      title={t('visits:doctors.title')}
      back
      footer={parent && current.length ? <Button {...add} /> : null}
    >
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={[family ? doctors : query]}>
          {() => (
            <>
              {current.length === 0 ? (
                <EmptyState icon={Stethoscope} title={t('visits:doctors.empty')} action={add} />
              ) : null}
              {current.map((doctor) => (
                <DoctorCard
                  key={doctor.id}
                  doctor={doctor}
                  onEdit={() => router.push({ pathname: '/doctor', params: { itemId: doctor.id } })}
                />
              ))}
              {archived.length > 0 ? (
                <>
                  <SectionHeader title={t('visits:doctors.archived')} />
                  {archived.map((doctor) => (
                    <DoctorCard key={doctor.id} doctor={doctor} />
                  ))}
                </>
              ) : null}
            </>
          )}
        </Gate>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.md, padding: spacing[4], gap: spacing[2] },
});
