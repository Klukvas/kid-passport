import { can, type Role } from '@kp/shared';
import { Tabs } from 'expo-router/js-tabs';
import { CalendarDays, FileText, House, Users, type LucideIcon } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { useCurrentFamily } from '../../src/core/session/useFamily';
import { TabBar } from '../../src/ui/TabBar';

const TABS = [
  { name: 'index', label: 'tabs.home', icon: House, visible: () => true },
  {
    name: 'calendar',
    label: 'tabs.calendar',
    icon: CalendarDays,
    // Relatives have no events of their own to see.
    visible: (role: Role) =>
      can({ role, isOwner: false }, 'visits.read') ||
      can({ role, isOwner: false }, 'activities.read'),
  },
  {
    name: 'documents',
    label: 'tabs.documents',
    icon: FileText,
    visible: (role: Role) => can({ role, isOwner: false }, 'documents.read'),
  },
  { name: 'family', label: 'tabs.family', icon: Users, visible: () => true },
] as const satisfies readonly {
  name: string;
  label: string;
  icon: LucideIcon;
  visible: (role: Role) => boolean;
}[];

export default function TabsLayout() {
  const { t } = useText();
  // Someone who is about to create a family will be its parent.
  const role = useCurrentFamily()?.role ?? 'PARENT';

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state, emitter, navigateToTab }) => (
        <TabBar
          items={TABS.filter((tab) => tab.visible(role)).map((tab) => {
            const index = state.routes.findIndex((route) => route.name === tab.name);
            const route = state.routes[index];
            return {
              key: tab.name,
              label: t(tab.label),
              icon: tab.icon,
              selected: state.index === index,
              onPress: () => {
                if (!route) return;
                const event = emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (state.index !== index && !event.defaultPrevented) navigateToTab(route.key);
              },
            };
          })}
        />
      )}
    >
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: t(tab.label) }} />
      ))}
    </Tabs>
  );
}
