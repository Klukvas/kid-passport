import { CalendarDays } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { useCurrentFamily } from '../../src/core/session/useFamily';
import { slotsFor } from '../../src/core/slots/registry';
import { Scaffold } from '../../src/ui/Scaffold';
import { Screen } from '../../src/ui/Screen';

export default function CalendarScreen() {
  const { t } = useText();
  const family = useCurrentFamily();
  const slots = slotsFor('calendar');
  if (!family || slots.length === 0) {
    return <Scaffold bottomInset={false} icon={CalendarDays} title={t('screens.calendar')} />;
  }
  return (
    <Screen title={t('screens.calendar')} bottomInset={false}>
      {slots.map(({ id, Component }) => (
        <Component key={id} familyId={family.familyId} role={family.role} />
      ))}
    </Screen>
  );
}
