import { brand } from '@kp/config';
import { type Role } from '@kp/shared';
import { useQueries } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { BookOpen, Plus, Settings } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { useText } from '../../core/i18n/useText';
import { useSession } from '../../core/session/useSession';
import { useFamilyName } from '../../core/session/useFamily';
import { slotsFor } from '../../core/slots/registry';
import { Button } from '../../ui/Button';
import { ChildCoverCard, ChildCoverSkeleton } from '../../ui/ChildCard';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { Ticket } from '../../ui/Ticket';
import { useChildren, useFamily, type Child } from '../child/data';
import { useAge } from '../child/format';
import { usePhoto } from '../child/photo';
import { Gate, Note } from '../child/ui';
import { useDoctors } from '../doctors/data';
import { cardQuery } from '../emergency/data';
import { allergiesQuery } from '../health/data';
import { takeResume } from '../onboarding/progress';
import { upcomingQuery, type Upcoming } from '../visits/data';
import { CARD_FRESH_MS, reread } from './reread';

export function HomeScreen() {
  const { t } = useText();
  const router = useRouter();
  const userId = useSession().user?.id;
  const { family, unknown, query } = useFamily();
  const name = useFamilyName(family?.familyId);

  useEffect(() => {
    if (!userId) return;
    void takeResume(userId).then(
      (found) => found && router.push(`/(onboarding)/${found.step}`),
      () => undefined,
    );
  }, [userId, router]);

  const familyId = family?.familyId;
  useFocusEffect(
    useCallback(() => {
      if (familyId) void reread(familyId, false).catch(() => undefined);
    }, [familyId]),
  );
  const [refreshing, setRefreshing] = useState(false);
  const pull = () => {
    if (!familyId) return void query.refetch();
    setRefreshing(true);
    void reread(familyId, true)
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  };

  const add = {
    label: t('children:add'),
    onPress: () => router.push(family ? '/add-child' : '/(onboarding)/child'),
  };

  return (
    <Screen
      title={name ?? brand.name}
      bottomInset={false}
      onRefresh={pull}
      refreshing={refreshing}
      headerAction={
        <IconButton
          label={t('settings:title')}
          icon={Settings}
          onPress={() => router.push('/settings')}
        />
      }
    >
      {unknown ? (
        <Gate queries={[query]}>{() => null}</Gate>
      ) : family ? (
        <Children familyId={family.familyId} role={family.role} add={add} />
      ) : (
        <>
          <EmptyState
            icon={BookOpen}
            title={t('children:emptyTitle')}
            text={t('children:emptyText')}
            action={add}
          />
          {slotsFor('homeEmpty').map(({ id, Component }) => (
            <Component key={id} />
          ))}
        </>
      )}
    </Screen>
  );
}

function Cover({
  familyId,
  child,
  position,
  badges,
}: {
  familyId: string;
  child: Child;
  position: number;
  badges: { label: string; warning?: boolean }[];
}) {
  const router = useRouter();
  const age = useAge();
  const photo = usePhoto(familyId, child.id, child.hasPhoto);
  return (
    <ChildCoverCard
      name={child.firstName}
      age={age(child.age)}
      position={position}
      photoUri={photo}
      badges={badges}
      readOnly={!child.writable && 'birthDate' in child}
      onPress={() => router.push(`/child/${child.id}`)}
    />
  );
}

function Children({
  familyId,
  role,
  add,
}: {
  familyId: string;
  role: Role;
  add: { label: string; onPress: () => void };
}) {
  const { t } = useText();
  const router = useRouter();
  const parent = role === 'PARENT';
  // What features add to home stays above the button that adds a child.
  const extra = slotsFor('home').map(({ id, Component }) => (
    <Component key={id} familyId={familyId} role={role} />
  ));
  const children = useChildren(familyId);
  const list = children.data ?? [];
  const allergies = useQueries({
    queries: list.map((child) => allergiesQuery(familyId, child.id)),
  });
  const upcoming = useQueries({
    queries: list.map((child) => ({ ...upcomingQuery(familyId, child.id), enabled: parent })),
  });
  // Fetched here so that a card is on the device before it is ever needed without a network.
  useQueries({
    queries: list.map((child) => ({
      ...cardQuery(familyId, child.id),
      staleTime: CARD_FRESH_MS,
    })),
  });
  const doctors = useDoctors(familyId, parent);

  if (children.data === undefined) {
    return children.isError || children.fetchStatus === 'paused' ? (
      <Gate queries={[children]}>{() => null}</Gate>
    ) : (
      <>
        <ChildCoverSkeleton />
        <ChildCoverSkeleton />
      </>
    );
  }
  if (list.length === 0) {
    return (
      <EmptyState
        icon={BookOpen}
        title={t('children:emptyTitle')}
        text={parent ? t('children:emptyText') : t('children:emptyForGuest')}
        {...(parent ? { action: add } : {})}
      />
    );
  }

  const events: (Upcoming & { childId: string; childName: string })[] = parent
    ? list
        .flatMap((child, index) =>
          (upcoming[index]?.data ?? []).map((event) => ({
            ...event,
            childId: child.id,
            childName: child.firstName,
          })),
        )
        .sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`))
        .slice(0, 5)
    : [];

  return (
    <>
      {list.map((child, position) => {
        const names = allergies[position]?.data?.map((item) => item.allergen) ?? [];
        return (
          <Cover
            key={child.id}
            familyId={familyId}
            child={child}
            position={position}
            badges={
              names.length
                ? [
                    {
                      label: t('children:allergyBadge', { names: names.join(', ') }),
                      warning: true,
                    },
                  ]
                : []
            }
          />
        );
      })}
      {parent ? (
        <>
          <SectionHeader title={t('children:upcoming')} />
          {events.length ? (
            events.map((event) => (
              <Ticket
                key={`${event.visitId}-${event.date}`}
                date={event.date}
                title={t('visits:ticket', { name: event.childName })}
                {...ticketLine([
                  event.time,
                  doctors.data?.find((doctor) => doctor.id === event.doctorId)?.name,
                ])}
                onPress={() => router.push(`/child/${event.childId}/visits`)}
              />
            ))
          ) : (
            <Note>{t('children:noUpcoming')}</Note>
          )}
        </>
      ) : null}
      {extra}
      {parent ? (
        <Button label={add.label} icon={Plus} variant="secondary" onPress={add.onPress} />
      ) : null}
    </>
  );
}

const ticketLine = (parts: readonly (string | null | undefined)[]) => {
  const subtitle = parts.filter(Boolean).join(' · ');
  return subtitle ? { subtitle } : {};
};
