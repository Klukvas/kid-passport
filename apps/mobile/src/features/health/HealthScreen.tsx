import { useRouter } from 'expo-router';
import { ClipboardPlus, Droplet, NotebookPen, Pill } from 'lucide-react-native';
import { useText } from '../../core/i18n/useText';
import { Button } from '../../ui/Button';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { SectionHeader } from '../../ui/SectionHeader';
import { isDetail, useChild, useFamily } from '../child/data';
import { bloodGroupLabel } from '../child/format';
import { Gate, NoAccess, Note } from '../child/ui';
import { useConditions, useMedications } from './data';
import { type RecordKind } from './records';

export function HealthScreen({ childId }: { childId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';
  const id = family?.familyId ?? '';
  const { query: list, child } = useChild(family?.familyId, childId);
  const medications = useMedications(id, childId, parent);
  const conditions = useConditions(id, childId, parent);
  const detail = child && isDetail(child) ? child : undefined;
  const safety = detail?.status === 'ACTIVE';
  const writable = detail?.writable ?? false;
  const open = (kind: RecordKind, itemId?: string) =>
    router.push({
      pathname: '/record',
      params: { childId, kind, ...(itemId ? { itemId } : {}) },
    });

  return (
    <Screen title={t('health:title')} {...(child ? { overline: child.firstName } : {})} back>
      {family && !parent ? (
        <NoAccess />
      ) : (
        <Gate queries={family ? [list, medications, conditions] : [query]}>
          {() => (
            <>
              <SectionHeader title={t('health:medications.title')} />
              {medications.data?.length ? (
                <ListGroup>
                  {medications.data.map((item) => (
                    <ListRow
                      key={item.id}
                      icon={Pill}
                      title={item.name}
                      {...subtitle([item.dosage, item.note])}
                      {...(safety ? { onPress: () => open('medications', item.id) } : {})}
                    />
                  ))}
                </ListGroup>
              ) : (
                <Note>{t('health:medications.empty')}</Note>
              )}
              {safety ? (
                <Button
                  label={t('health:medications.add')}
                  variant="secondary"
                  onPress={() => open('medications')}
                />
              ) : null}

              <SectionHeader title={t('health:conditions.title')} />
              {conditions.data?.length ? (
                <ListGroup>
                  {conditions.data.map((item) => (
                    <ListRow
                      key={item.id}
                      icon={ClipboardPlus}
                      title={item.text}
                      {...(writable ? { onPress: () => open('conditions', item.id) } : {})}
                    />
                  ))}
                </ListGroup>
              ) : (
                <Note>{t('health:conditions.empty')}</Note>
              )}
              {writable ? (
                <Button
                  label={t('health:conditions.add')}
                  variant="secondary"
                  onPress={() => open('conditions')}
                />
              ) : null}

              <SectionHeader title={t('health:other')} />
              <ListGroup>
                <ListRow
                  icon={Droplet}
                  title={t('children:bloodGroup')}
                  subtitle={
                    detail?.bloodGroup
                      ? bloodGroupLabel(detail.bloodGroup)
                      : t('states.notSpecified')
                  }
                  {...(safety ? { onPress: () => open('bloodGroup') } : {})}
                />
                <ListRow
                  icon={NotebookPen}
                  title={t('children:notes')}
                  subtitle={detail?.notes ?? t('states.notSpecified')}
                  {...(writable ? { onPress: () => open('notes') } : {})}
                />
              </ListGroup>
              {writable ? null : <Note>{t('children:readOnlyHint')}</Note>}
            </>
          )}
        </Gate>
      )}
    </Screen>
  );
}

const subtitle = (parts: readonly (string | null)[]) => {
  const text = parts.filter(Boolean).join(' · ');
  return text ? { subtitle: text } : {};
};
