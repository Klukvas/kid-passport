import { BookOpen, Calendar, FileText, House, TriangleAlert, Users } from 'lucide-react-native';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useText } from '../core/i18n/useText';
import { spacing } from '../core/theme';
import { Heading } from '../ui/AppText';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { ChildCoverCard, ChildCoverSkeleton, ChildDataPage } from '../ui/ChildCard';
import { CodeField } from '../ui/CodeField';
import { DateField } from '../ui/DateField';
import { EmptyState } from '../ui/EmptyState';
import { ListGroup, ListRow } from '../ui/ListRow';
import { QrCard, type LinkTtl } from '../ui/QrCard';
import { Screen } from '../ui/Screen';
import { SectionHeader } from '../ui/SectionHeader';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';
import { StampList } from '../ui/Stamp';
import { TabBar } from '../ui/TabBar';
import { TextField } from '../ui/TextField';
import { Ticket } from '../ui/Ticket';
import { Toast, useToast } from '../ui/Toast';
import { sample } from './samples';

const noop = () => {};

function Covers() {
  const { t } = useText();
  return (
    <>
      {sample.children.map((child, position) => (
        <ChildCoverCard
          key={child.name}
          name={child.name}
          age={t('children:years', { count: child.years })}
          position={position}
          badges={child.badges}
          readOnly={child.readOnly}
          onPress={noop}
        />
      ))}
      <ChildCoverSkeleton />
    </>
  );
}

function Page() {
  const { t } = useText();
  return (
    <>
      {sample.children.slice(0, 2).map((child, position) => (
        <ChildDataPage
          key={child.name}
          name={child.name}
          position={position}
          fields={[
            { label: t('children:birthDate'), value: sample.birthDate },
            { label: t('card.age'), value: t('children:years', { count: child.years }) },
            { label: t('children:bloodGroup'), value: sample.bloodGroup },
            { label: t('children:calendar'), value: t('children:calendarUA') },
          ]}
        />
      ))}
      <SectionHeader
        title={t('children:upcoming')}
        action={{ label: t('screens.calendar'), onPress: noop }}
      />
      {sample.events.map((event) => (
        <Ticket key={event.title} {...event} />
      ))}
      <ListGroup>
        <ListRow
          icon={TriangleAlert}
          attention
          title={t('health:allergies.title')}
          subtitle={sample.allergen}
          onPress={noop}
        />
        <ListRow icon={FileText} title={t('screens.documents')} onPress={noop} />
        <ListRow title={t('screens.health')} lockedReason={t('errors:FORBIDDEN')} onPress={noop} />
      </ListGroup>
    </>
  );
}

function Controls() {
  const { t } = useText();
  const [checked, setChecked] = useState(false);
  const [country, setCountry] = useState<'UA' | 'PL'>('UA');
  const [code, setCode] = useState('');
  return (
    <>
      <Button label={t('actions.save')} onPress={noop} />
      <Button label={t('actions.save')} disabled onPress={noop} />
      <Button label={t('actions.save')} loading loadingLabel={t('states.saving')} onPress={noop} />
      <Button label={t('actions.cancel')} variant="secondary" onPress={noop} />
      <Button label={t('actions.later')} variant="ghost" onPress={noop} />
      <Button label={t('emergency:link.revoke')} variant="danger" onPress={noop} />
      <Button label={t('emergency:open')} variant="dangerFilled" onPress={noop} />
      <TextField
        label={t('visits:doctors.clinic')}
        placeholder={t('states.optional')}
        value=""
        onChangeText={noop}
      />
      <TextField
        label={t('children:firstName')}
        value={sample.children[0]?.name ?? ''}
        onChangeText={noop}
      />
      <TextField
        label={t('auth:emailLabel')}
        value={sample.email}
        error={t('errors:fields.invalid_email')}
        onChangeText={noop}
      />
      <TextField label={t('auth:emailLabel')} value={sample.email} disabled />
      <CodeField label={t('auth:codeLabel')} length={6} value={code} onChange={setCode} />
      <DateField label={t('children:birthDate')} value="2020-04-12" onChange={noop} />
      <Segmented
        label={t('children:calendar')}
        value={country}
        onChange={setCountry}
        options={[
          { value: 'UA', label: t('children:calendarUA') },
          { value: 'PL', label: t('children:calendarPL') },
        ]}
      />
      <Checkbox label={t('consents:healthData')} checked={checked} onChange={setChecked} />
      <Checkbox label={t('consents:documents')} checked onChange={noop} />
    </>
  );
}

function Feedback() {
  const { t } = useText();
  const toast = useToast();
  const [sheet, setSheet] = useState(false);
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
        <Badge variant="warn" icon={TriangleAlert} label={sample.allergen} />
        <Badge variant="info" label={t('visits:planned')} />
        <Badge variant="ok" label={t('card.done')} />
        <Badge variant="bad" label={t('emergency:link.inactive')} />
        <Badge variant="off" label={t('states.readOnly')} />
      </View>
      <Toast message={t('states.saved')} onDismiss={noop} />
      <Toast
        message={t('states.offlineAction')}
        tone="error"
        action={{ label: t('actions.retry'), onPress: noop }}
        onDismiss={noop}
      />
      <EmptyState
        icon={BookOpen}
        title={t('children:emptyTitle')}
        text={t('children:emptyText')}
        action={{ label: t('children:add'), onPress: noop }}
      />
      <Button
        label={t('emergency:link.revoke')}
        variant="secondary"
        onPress={() => setSheet(true)}
      />
      <Button label={t('actions.done')} onPress={() => toast({ message: t('states.saved') })} />
      <Sheet
        visible={sheet}
        onClose={() => setSheet(false)}
        title={t('emergency:link.revoke')}
        text={t('emergency:link.revokeConfirm')}
      >
        <Button
          label={t('emergency:link.revoke')}
          variant="danger"
          onPress={() => setSheet(false)}
        />
        <Button label={t('actions.cancel')} variant="ghost" onPress={() => setSheet(false)} />
      </Sheet>
      <TabBar
        items={[
          { key: 'home', label: t('tabs.home'), icon: House, selected: true, onPress: noop },
          { key: 'cal', label: t('tabs.calendar'), icon: Calendar, selected: false, onPress: noop },
          {
            key: 'doc',
            label: t('tabs.documents'),
            icon: FileText,
            selected: false,
            onPress: noop,
          },
          { key: 'fam', label: t('tabs.family'), icon: Users, selected: false, onPress: noop },
        ]}
      />
    </>
  );
}

function Records() {
  return (
    <>
      <StampList records={sample.stamps} />
      <StampList records={sample.stamps.slice(0, 2)} plain />
    </>
  );
}

function Qr() {
  const [ttl, setTtl] = useState<LinkTtl>('30d');
  const handlers = { ttl, onTtlChange: setTtl, onCreate: noop, onShare: noop, onRevoke: noop };
  return (
    <>
      <QrCard
        state="active"
        url={sample.emergencyUrl}
        expiresAt="2027-01-22"
        opens={3}
        {...handlers}
      />
      <QrCard state="inactive" {...handlers} />
    </>
  );
}

const SECTIONS = {
  covers: Covers,
  page: Page,
  controls: Controls,
  feedback: Feedback,
  records: Records,
  qr: Qr,
};

/** `/gallery?section=…`; without a section every component is listed. */
export function Gallery() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const shown = Object.entries(SECTIONS).filter(([name]) => !section || name === section);
  return (
    <Screen title={sample.galleryTitle}>
      {shown.map(([name, Section]) => (
        <View key={name} style={{ gap: spacing[4] }}>
          <Heading variant="heading">{name}</Heading>
          <Section />
        </View>
      ))}
    </Screen>
  );
}
