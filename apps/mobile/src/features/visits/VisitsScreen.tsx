import { type Doctor, type Visit } from '@kp/shared';
import { useRouter } from 'expo-router';
import { CalendarDays, Stethoscope } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { formatDate } from '../../core/i18n/format';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { deviceToday, useChild, useFamily } from '../child/data';
import { Gate, NoAccess, Note } from '../child/ui';
import { useDoctors } from '../doctors/data';
import { useVisits } from './data';

export function VisitsScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const visits = useVisits(id, childId, parent);
  const doctors = useDoctors(id, parent);
  const writable = parent && child?.writable === true;
  const today = deviceToday();
  const open = (itemId?: string) =>
    router.push({ pathname: '/visit', params: { childId, ...(itemId ? { itemId } : {}) } });
  const add = { label: t('visits:add'), onPress: () => open() };
  const planned = visits.data?.filter((visit) => visit.visitOn > today).reverse() ?? [];
  const past = visits.data?.filter((visit) => visit.visitOn <= today) ?? [];

  return (
    <Screen
      title={t('visits:title')}
      {...(child ? { overline: child.firstName } : {})}
      back
      footer={writable && visits.data?.length ? <Button {...add} /> : null}
    >
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={[family ? visits : query]}>
          {() => (
            <>
              <ListGroup>
                <ListRow
                  icon={Stethoscope}
                  title={t('visits:doctors.title')}
                  onPress={() => router.push('/doctors')}
                />
              </ListGroup>
              {visits.data?.length === 0 ? (
                <EmptyState
                  icon={CalendarDays}
                  title={t('visits:empty')}
                  {...(writable ? { action: add } : {})}
                />
              ) : null}
              <Group
                title={t('visits:planned')}
                visits={planned}
                doctors={doctors.data}
                onOpen={writable ? open : undefined}
              />
              <Group
                title={t('visits:past')}
                visits={past}
                doctors={doctors.data}
                onOpen={writable ? open : undefined}
              />
              {child && !child.writable ? <Note>{t('children:readOnlyHint')}</Note> : null}
            </>
          )}
        </Gate>
      )}
    </Screen>
  );
}

function Group({
  title,
  visits,
  doctors,
  onOpen,
}: {
  title: string;
  visits: readonly Visit[];
  doctors: readonly Doctor[] | undefined;
  onOpen?: ((itemId: string) => void) | undefined;
}) {
  const { t } = useText();
  if (visits.length === 0) return null;
  return (
    <>
      <SectionHeader title={title} />
      <ListGroup>
        {visits.map((visit) => {
          const lines = [
            doctors?.find((doctor) => doctor.id === visit.doctorId)?.name,
            visit.reason,
            visit.prescriptions
              ? t('visits:prescriptionsLine', { text: visit.prescriptions })
              : null,
            visit.nextVisitOn
              ? t('visits:nextLine', { date: formatDate(visit.nextVisitOn) })
              : null,
          ].filter(Boolean);
          return (
            <ListRow
              key={visit.id}
              icon={CalendarDays}
              title={[formatDate(visit.visitOn), visit.visitTime].filter(Boolean).join(', ')}
              {...(lines.length ? { subtitle: lines.join('\n') } : {})}
              {...(onOpen ? { onPress: () => onOpen(visit.id) } : {})}
            />
          );
        })}
      </ListGroup>
    </>
  );
}
