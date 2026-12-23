import { type LucideIcon } from 'lucide-react-native';
import { useText } from '../core/i18n/useText';
import { EmptyState } from './EmptyState';
import { Screen, type ScreenProps } from './Screen';

/** A route whose feature is not built yet: a real screen with its title, never a blank page. */
export function Scaffold({
  icon,
  ...props
}: Pick<ScreenProps, 'title' | 'overline' | 'back' | 'bottomInset'> & { icon: LucideIcon }) {
  const { t } = useText();
  return (
    <Screen {...props}>
      <EmptyState icon={icon} title={t('states.notReady')} />
    </Screen>
  );
}
