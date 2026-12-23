import { useText } from '../../core/i18n/useText';
import { formatDate } from '../../core/i18n/format';
import { type ChildContext } from '../../core/slots/types';
import { ChildDataPage } from '../../ui/ChildCard';
import { isDetail, useChild } from './data';
import { bloodGroupLabel, useAge } from './format';
import { usePhoto } from './photo';
import { Note } from './ui';

export function DataPageSection({ familyId, childId }: ChildContext) {
  const { t } = useText();
  const age = useAge();
  const { child, position } = useChild(familyId, childId);
  const photo = usePhoto(familyId, childId, child?.hasPhoto ?? false);
  if (!child) return null;

  const fields = isDetail(child)
    ? [
        {
          label: t('children:birthDate'),
          value: formatDate(child.birthDate, {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          }),
        },
        { label: t('card.age'), value: age(child.age) },
        {
          label: t('children:bloodGroup'),
          value: child.bloodGroup ? bloodGroupLabel(child.bloodGroup) : t('states.notSpecified'),
        },
        {
          label: t('children:calendarShort'),
          value: child.calendarCountry
            ? t(`children:calendar${child.calendarCountry}`)
            : t('states.notSpecified'),
        },
      ]
    : [{ label: t('card.age'), value: age(child.age) }];

  const name = [child.firstName, isDetail(child) ? child.lastName : null].filter(Boolean).join(' ');
  return (
    <>
      <ChildDataPage name={name} position={position} photoUri={photo} fields={fields} />
      {child.writable || !isDetail(child) ? null : <Note>{t('children:readOnlyHint')}</Note>}
    </>
  );
}
