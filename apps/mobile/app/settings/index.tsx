import { flags } from '@kp/config';
import { can, type Permission } from '@kp/shared';
import { useRouter, type Href } from 'expo-router';
import {
  Bell,
  Download,
  KeyRound,
  Languages,
  Lock,
  ShieldCheck,
  Ticket,
  Trash2,
  type LucideIcon,
} from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { useCurrentFamily } from '../../src/core/session/useFamily';
import { signOut } from '../../src/core/services';
import { slotsFor } from '../../src/core/slots/registry';
import { setTheme, THEME_PREFERENCES, themePreference } from '../../src/core/theme';
import { Button } from '../../src/ui/Button';
import { ListGroup, ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';
import { Segmented } from '../../src/ui/Segmented';

export default function SettingsScreen() {
  const { t } = useText();
  const router = useRouter();
  const family = useCurrentFamily();
  const theme = themePreference.use();
  const allowed = (permission: Permission) => family !== null && can(family, permission);

  const rows: { href: Href; title: string; icon: LucideIcon; shown: boolean }[] = [
    { href: '/settings/language', title: t('settings:language'), icon: Languages, shown: true },
    { href: '/settings/lock', title: t('settings:appLock'), icon: Lock, shown: true },
    {
      href: '/settings/consents',
      title: t('settings:consents'),
      icon: ShieldCheck,
      shown: allowed('consents.manage'),
    },
    { href: '/settings/reminders', title: t('screens.reminders'), icon: Bell, shown: true },
    {
      href: '/settings/subscription',
      title: t('screens.plan'),
      icon: Ticket,
      shown: allowed('billing.manage'),
    },
    {
      href: '/settings/export',
      title: t('screens.export'),
      icon: Download,
      shown: allowed('export.manage'),
    },
    { href: '/settings/deletion', title: t('screens.deletion'), icon: Trash2, shown: true },
    {
      href: '/settings/passkeys',
      title: t('screens.passkeys'),
      icon: KeyRound,
      shown: flags.passkey,
    },
  ];

  return (
    <Screen title={t('settings:title')} back>
      <ListGroup>
        {rows
          .filter((row) => row.shown)
          .map((row) => (
            <ListRow
              key={row.title}
              icon={row.icon}
              title={row.title}
              onPress={() => router.push(row.href)}
            />
          ))}
      </ListGroup>
      {slotsFor('settings').map(({ id, Component }) => (
        <Component key={id} />
      ))}
      <Segmented
        label={t('theme.title')}
        value={theme}
        onChange={(value) => void setTheme(value)}
        options={THEME_PREFERENCES.map((value) => ({ value, label: t(`theme.${value}`) }))}
      />
      <Button label={t('auth:signOut')} variant="secondary" onPress={() => void signOut()} />
    </Screen>
  );
}
