import { brand } from '@kp/config';
import { type CalendarItem, type Vaccinations, type VaccineRecord } from '@kp/shared';
import { useRouter } from 'expo-router';
import { CheckCheck, CircleCheck, Plus, Syringe, Stethoscope } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { radii, spacing, useTheme } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { useChild, useFamily } from '../child/data';
import { useSubmit } from '../child/forms';
import { Gate, NoAccess, Note } from '../child/ui';
import { useAge } from '../child/format';
import { CalendarChoiceForm } from './CalendarForm';
import { lastBulk, useVaccinations, type Bulk } from './data';
import { groupItems, hasSexNote, reviewable } from './model';
import { useItemText } from './text';
import { useUndo } from './useUndo';

/** Long lists start short: a newborn has some fifty items ahead. */
const SHORT = 5;

export function VaccinationsScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { child } = useChild(family?.familyId, childId);
  const vaccinations = useVaccinations(id, childId, parent);

  return (
    <Screen title={t('vaccinations:title')} {...(child ? { overline: child.firstName } : {})} back>
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={[family ? vaccinations : query]}>
          {() =>
            vaccinations.data?.calendar ? (
              <Calendar
                childId={childId}
                view={vaccinations.data}
                writable={child?.writable === true}
              />
            ) : (
              <CalendarChoiceForm familyId={id} childId={childId} current={null} />
            )
          }
        </Gate>
      )}
    </Screen>
  );
}

function Calendar({
  childId,
  view,
  writable,
}: {
  childId: string;
  view: Vaccinations;
  writable: boolean;
}) {
  const { t } = useText();
  const router = useRouter();
  const calendar = view.calendar!;
  const groups = groupItems(view.items);
  const bulk = lastBulk.use();
  const open = (params: { doseKey?: string; recordId?: string }) =>
    router.push({ pathname: '/vaccine', params: { childId, ...params } });
  const choose = () => router.push({ pathname: '/vaccine-calendar', params: { childId } });
  const country = t(`vaccinations:country${calendar.country}`);
  const scheme = calendar.country === 'PL' ? t(`vaccinations:variants.${calendar.variant}`) : null;

  return (
    <>
      <Note>{t(`vaccinations:planned.${calendar.country}`)}</Note>
      <ListGroup>
        <ListRow
          icon={Syringe}
          title={[country, scheme].filter(Boolean).join(' · ')}
          subtitle={t('vaccinations:change')}
          {...(writable ? { onPress: choose } : {})}
        />
      </ListGroup>
      {calendar.variantChosen ? null : <Note>{t('vaccinations:variantNotChosen')}</Note>}
      {calendar.variantRetired ? <Note>{t('vaccinations:variantRetired')}</Note> : null}
      {hasSexNote(view) ? (
        <Note>{`${t('vaccinations:disease.hpv')}: ${t('vaccinations:sexUnspecified')} ${t('vaccinations:sexHint')}`}</Note>
      ) : null}
      {writable ? null : <Note>{t('vaccinations:readOnly')}</Note>}
      {bulk?.childId === childId && bulk.ids.length > 0 ? <UndoCard bulk={bulk} /> : null}
      {writable && reviewable(view.items).length > 0 ? (
        <Button
          label={t('vaccinations:markAll')}
          icon={CheckCheck}
          variant="secondary"
          onPress={() => router.push({ pathname: '/vaccine-review', params: { childId } })}
        />
      ) : null}

      <Items title={t('vaccinations:now')} items={groups.current} onOpen={open} limit={Infinity} />
      <Items title={t('vaccinations:ahead')} items={groups.upcoming} onOpen={open} />
      <Items title={t('vaccinations:past')} items={groups.earlier} onOpen={open} />
      <Items title={t('vaccinations:doneGroup')} items={groups.done} onOpen={open} />
      <Items title={t('vaccinations:undatedGroup')} items={groups.undated} onOpen={open} />

      <Own records={view.otherRecords} writable={writable} onOpen={open} />
      <Recommended rows={view.recommended} />
      <Sources sources={calendar.current.sources} />
      <Note>{t('disclaimer', { brand: brand.name })}</Note>
    </>
  );
}

function UndoCard({ bulk }: { bulk: Bulk }) {
  const { t } = useText();
  const { colors } = useTheme();
  const undo = useUndo();
  const action = useSubmit(() => undo(bulk));
  return (
    <View role="status" style={[styles.undo, { backgroundColor: colors.successSoft }]}>
      <AppText variant="bodyStrong" color="success">
        {t('vaccinations:bulkDone', { count: bulk.ids.length })}
      </AppText>
      <Button
        label={t('vaccinations:undo')}
        variant="secondary"
        loading={action.pending}
        loadingLabel={t('states.saving')}
        onPress={() => action.submit()}
      />
    </View>
  );
}

function Items({
  title,
  items,
  onOpen,
  limit = SHORT,
}: {
  title: string;
  items: readonly CalendarItem[];
  onOpen: (params: { doseKey: string }) => void;
  limit?: number;
}) {
  const { t } = useText();
  const text = useItemText();
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  // Hiding one row behind a button would save nothing.
  const long = items.length > limit + 1;
  const shown = long && !all ? items.slice(0, limit) : items;
  const more = all
    ? t('vaccinations:showLess')
    : t('vaccinations:showAll', { count: items.length });
  return (
    <>
      <SectionHeader title={title} />
      <ListGroup>
        {shown.map((item) => {
          const lines = [
            item.record ? text.done(item.record) : text.period(item),
            item.record?.note,
            item.sexUnspecified ? t('vaccinations:sexUnspecified') : null,
            item.note && !item.record ? t(`vaccinations:notes.${item.note}`) : null,
          ].filter(Boolean);
          return (
            <ListRow
              key={item.doseKey}
              icon={item.record ? CircleCheck : item.kind === 'CHECKUP' ? Stethoscope : Syringe}
              attention={item.state === 'current'}
              title={text.name(item)}
              {...(lines.length ? { subtitle: lines.join('\n') } : {})}
              onPress={() => onOpen({ doseKey: item.doseKey })}
            />
          );
        })}
      </ListGroup>
      {long ? (
        <Button
          label={more}
          accessibilityLabel={`${title}: ${more}`}
          variant="ghost"
          onPress={() => setAll(!all)}
        />
      ) : null}
    </>
  );
}

function Own({
  records,
  writable,
  onOpen,
}: {
  records: readonly VaccineRecord[];
  writable: boolean;
  onOpen: (params: { recordId?: string }) => void;
}) {
  const { t } = useText();
  const text = useItemText();
  return (
    <>
      <SectionHeader title={t('vaccinations:ownSection')} />
      {records.length ? (
        <ListGroup>
          {records.map((record) => (
            <ListRow
              key={record.id}
              icon={CircleCheck}
              title={record.customName ?? t('vaccinations:otherMark')}
              subtitle={[text.done(record), record.note].filter(Boolean).join('\n')}
              onPress={() => onOpen({ recordId: record.id })}
            />
          ))}
        </ListGroup>
      ) : (
        <Note>{t('vaccinations:ownEmpty')}</Note>
      )}
      {writable ? (
        <Button
          label={t('vaccinations:addOwn')}
          icon={Plus}
          variant="secondary"
          onPress={() => onOpen({})}
        />
      ) : null}
    </>
  );
}

function Recommended({ rows }: { rows: Vaccinations['recommended'] }) {
  const { t } = useText();
  const text = useItemText();
  const age = useAge();
  if (rows.length === 0) return null;
  const from = (value: Vaccinations['recommended'][number]['fromAge']) => {
    if (!value) return null;
    // Weeks and days stay rare in this list; ages in months and years are what it uses.
    if ('years' in value) return age({ years: value.years, months: 0 });
    if ('months' in value) return age({ years: 0, months: value.months });
    if ('weeks' in value) return t('vaccinations:weeks', { count: value.weeks });
    return t('vaccinations:days', { count: value.days });
  };
  return (
    <>
      <SectionHeader title={t('vaccinations:recommended')} />
      <Note>{t('vaccinations:recommendedHint')}</Note>
      <ListGroup>
        {rows.map((row) => {
          const start = from(row.fromAge);
          const lines = [
            start ? t('vaccinations:recommendedFrom', { age: start }) : null,
            row.note ? t(`vaccinations:notes.${row.note}`) : null,
          ].filter(Boolean);
          return (
            <ListRow
              key={row.key}
              title={text.disease(row.disease)}
              {...(lines.length ? { subtitle: lines.join('\n') } : {})}
            />
          );
        })}
      </ListGroup>
    </>
  );
}

function Sources({
  sources,
}: {
  sources: readonly { name: string; url: string; version: string }[];
}) {
  const { t } = useText();
  const toast = useToast();
  return (
    <>
      <SectionHeader title={t('vaccinations:sourceTitle')} />
      <ListGroup>
        {sources.map((source) => (
          <ListRow
            key={source.url}
            title={source.name}
            subtitle={t('vaccinations:sourceVersion', { version: source.version })}
            onPress={() => {
              Linking.openURL(source.url).catch(() =>
                toast({ message: t('visits:doctors.cannotOpen'), tone: 'error' }),
              );
            }}
          />
        ))}
      </ListGroup>
    </>
  );
}

const styles = StyleSheet.create({
  undo: { gap: spacing[3], padding: spacing[4], borderRadius: radii.md },
});
