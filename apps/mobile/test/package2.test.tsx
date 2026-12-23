import i18next from 'i18next';
import '../src/core/i18n';
import { resources, type CalendarItem } from '@kp/shared';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { type ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { notifications } from '../src/core/native/notifications';
import { secureStore } from '../src/core/native/secureStore';
import { familyCache, queryClient, session } from '../src/core/services';
import { CalendarEvents } from '../src/features/calendar/CalendarEvents';
import { eventKind, eventsOf, stillAhead } from '../src/features/calendar/model';
import { forgetDelivery } from '../src/features/reminders/device';
import {
  cancelReminders,
  planFrom,
  planReminders,
  PLANNED_KEY,
} from '../src/features/reminders/local';
import { RemindersScreen } from '../src/features/reminders/RemindersScreen';
import { reminderSession } from '../src/features/reminders/session';
import { tapTarget } from '../src/features/reminders/taps';
import { groupItems, reviewable, tickedAtStart } from '../src/features/vaccinations/model';
import { VaccinationsScreen } from '../src/features/vaccinations/VaccinationsScreen';

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  Redirect: () => null,
}));

const FAMILY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHILD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

type Role = 'PARENT' | 'RELATIVE' | 'NANNY';

const item = (over: Partial<CalendarItem>): CalendarItem => ({
  doseKey: 'UA-HEPB-1',
  kind: 'VACCINATION',
  disease: 'hepatitisB',
  dose: 1,
  booster: null,
  from: '2030-03-01',
  to: null,
  state: 'upcoming',
  sexUnspecified: false,
  note: null,
  needsConfirmation: null,
  calendarId: 'UA-2026-01-01',
  record: null,
  ...over,
});

const server = {
  role: 'PARENT' as Role,
  down: false,
  status: 200,
  timezone: 'Pacific/Auckland',
  reminders: [] as { id: string; kind: string; childId: string; at: string; date: string }[],
  calls: [] as { line: string; body: unknown }[],
};

function answer(method: string, path: string): [number, unknown] {
  const parent = server.role === 'PARENT';
  if (path === '/me/access') {
    const family = { familyId: FAMILY, name: null, role: server.role, isOwner: parent };
    return [200, { families: [{ ...family, version: 1, expiresAt: null }] }];
  }
  if (path === '/me') {
    return [
      200,
      {
        id: USER,
        email: 'a@example.com',
        locale: 'uk',
        timezone: server.timezone,
        reminderTime: '09:00',
        marketingOptIn: false,
      },
    ];
  }
  if (path === '/me/devices/current') return [200, {}];
  if (path.endsWith('/reminders/upcoming')) {
    return server.status === 200
      ? [200, { reminders: server.reminders }]
      : [server.status, { error: { code: 'FORBIDDEN', requestId: 'r' } }];
  }
  if (path.endsWith('/reminders/preferences')) return [200, { preferences: [] }];
  if (path.endsWith('/children')) {
    const summary = {
      id: CHILD,
      firstName: 'Марко',
      hasPhoto: false,
      age: { years: 4, months: 0 },
      status: 'ACTIVE',
      writable: true,
    };
    return [200, { children: [summary] }];
  }
  return [404, { error: { code: 'NOT_FOUND', requestId: 'r' } }];
}

const fakeFetch = jest.fn(async (input: string, init: { method: string; body?: string }) => {
  if (server.down) throw new TypeError('network');
  const path = input.slice(input.indexOf('/v1') + 3);
  server.calls.push({
    line: `${init.method} ${path}`,
    body: init.body ? JSON.parse(init.body) : undefined,
  });
  const [status, body] = answer(init.method, path);
  return {
    status,
    text: async () => JSON.stringify(body),
    headers: {
      get: (name: string) => (name === 'X-KP-Access' ? `${FAMILY}:1:${server.role}` : null),
    },
  };
});

const metrics = {
  frame: { x: 0, y: 0, width: 375, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = (ui: ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
    </SafeAreaProvider>,
  );

const reminder = (hash: string, at = '2099-01-01T07:00:00.000Z') => ({
  id: `calendar:${CHILD}:2099-01-02:OPENING:${hash}`,
  kind: 'VACCINATION',
  childId: CHILD,
  at,
  date: '2099-01-02',
});

/** What is scheduled on the fake device. */
let scheduled: { at: Date; data: Record<string, string> | undefined; text: string }[] = [];
let order: string[] = [];

beforeAll(async () => {
  await i18next.changeLanguage('uk');
  globalThis.fetch = fakeFetch as unknown as typeof fetch;
});

beforeEach(async () => {
  Object.assign(server, { role: 'PARENT', down: false, status: 200, reminders: [], calls: [] });
  server.timezone = 'Pacific/Auckland';
  scheduled = [];
  order = [];
  jest.restoreAllMocks();
  jest.spyOn(notifications, 'permission').mockResolvedValue('granted');
  jest.spyOn(notifications, 'pushToken').mockResolvedValue(null);
  jest.spyOn(notifications, 'cancelAll').mockImplementation(async () => {
    order.push('cancel');
    scheduled = [];
  });
  jest.spyOn(notifications, 'scheduleLocal').mockImplementation(async (title, body, at, data) => {
    order.push('schedule');
    scheduled.push({ at, data, text: `${title} ${body}` });
    return 'id';
  });
  forgetDelivery();
  onlineManager.setOnline(true);
  queryClient.clear();
  await familyCache.wipeAll();
  await secureStore.delete(PLANNED_KEY);
  await session.start(
    { accessToken: 'a', accessExpiresAt: '2099-01-01T00:00:00.000Z', refreshToken: 'r' },
    {
      id: USER,
      email: 'a@example.com',
      locale: 'uk',
      timezone: 'Europe/Kyiv',
      reminderTime: '09:00',
      marketingOptIn: false,
    },
  );
});

const sent = () => server.calls.map((call) => call.line);

describe('the list of a child', () => {
  const items = [
    item({ doseKey: 'A', state: 'done' }),
    item({ doseKey: 'B', state: 'earlier', from: '2020-01-01' }),
    item({ doseKey: 'C', state: 'earlier', from: '2021-01-01' }),
    item({ doseKey: 'D', state: 'current' }),
    item({ doseKey: 'E', state: 'upcoming' }),
    item({ doseKey: 'F', state: 'undated', from: null }),
  ];

  it('groups by state, with what is past newest first', () => {
    const groups = groupItems(items);
    expect(groups.earlier.map((i) => i.doseKey)).toEqual(['C', 'B']);
    expect(groups.current).toHaveLength(1);
    expect(groups.undated).toHaveLength(1);
  });

  it('offers only opened windows to mark at once, and ticks only the closed ones', () => {
    expect(reviewable(items).map((i) => i.doseKey)).toEqual(['B', 'C', 'D']);
    expect(tickedAtStart(reviewable(items))).toEqual(['B', 'C']);
  });
});

describe('coming calendar events', () => {
  const events = eventsOf(
    [
      item({ doseKey: 'A', from: '2030-03-01' }),
      item({ doseKey: 'B', from: '2030-03-01', kind: 'CHECKUP', to: '2030-03-20' }),
      item({ doseKey: 'C', from: '2030-05-01', kind: 'CHECKUP' }),
      item({ doseKey: 'D', from: '2032-01-01' }),
      item({ doseKey: 'E', from: '2029-01-01', state: 'earlier' }),
      item({ doseKey: 'F', from: null, state: 'undated' }),
    ],
    '2030-02-01',
  );

  it('merges vaccines and check-ups of one day, a year ahead, without marks or notes', () => {
    expect(events.map((event) => [event.date, eventKind(event.items)])).toEqual([
      ['2030-03-01', 'both'],
      ['2030-05-01', 'checkup'],
    ]);
    expect(events[0]).toMatchObject({ to: '2030-03-20', end: '2030-03-31' });
    expect(Object.keys(events[0]!.items[0]!)).not.toContain('record');
  });

  it('drops from a saved copy what has closed since', () => {
    expect(stillAhead(events, '2030-04-15').map((event) => event.date)).toEqual(['2030-05-01']);
  });
});

describe('wording', () => {
  const words = (lang: 'uk' | 'pl' | 'en') =>
    JSON.stringify([
      resources[lang].vaccinations,
      resources[lang].calendar,
      resources[lang].reminders,
    ]);

  it('never judges: nothing is overdue or missed', () => {
    expect(words('uk')).not.toMatch(/простроч|пропущ|пропуст|запізн/i);
    expect(words('pl')).not.toMatch(/zaległ|pominię|przegapi|spóźni|przetermin/i);
    expect(words('en')).not.toMatch(/overdue|missed|\blate\b/i);
  });

  it('keeps the notification text free of names and health', () => {
    for (const lang of ['uk', 'pl', 'en'] as const) {
      const { title, body } = resources[lang].reminders.push;
      expect(`${title} ${body}`).not.toMatch(/{{|щепл|szczepie|vaccin|візит|wizyt|visit/i);
    }
  });
});

describe('planning local notifications', () => {
  it('forgets nothing that fired, although the id of the reminder changed', () => {
    const now = Date.parse('2099-01-01T08:00:00.000Z');
    const first = planFrom([reminder('aaaa')], {}, now - 7_200_000);
    expect(first.schedule).toHaveLength(1);
    // One dose was marked: the same window, another id, offered again for the next day.
    const again = planFrom([reminder('bbbb', '2099-01-02T07:00:00.000Z')], first.planned, now);
    expect(again.schedule).toEqual([]);
  });

  it('replaces the whole set each time, never adding by id', async () => {
    server.reminders = [reminder('aaaa')];
    await planReminders(FAMILY);
    server.reminders = [reminder('bbbb')];
    await planReminders(FAMILY);
    expect(order).toEqual(['cancel', 'schedule', 'cancel', 'schedule']);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.data).toMatchObject({ type: 'reminder', familyId: FAMILY });
    expect(scheduled[0]!.text).not.toContain('Марко');
  });

  it('leaves a device with a push token to the server', async () => {
    jest.spyOn(notifications, 'pushToken').mockResolvedValue('ExponentPushToken[x]');
    server.reminders = [reminder('aaaa')];
    await planReminders(FAMILY);
    expect(order).toEqual(['cancel']);
    expect(server.calls.find((c) => c.line === 'PUT /me/devices/current')?.body).toMatchObject({
      expoPushToken: 'ExponentPushToken[x]',
    });
    expect(sent()).not.toContain(`GET /families/${FAMILY}/reminders/upcoming`);
  });

  it('plans nothing without permission and asks for none', async () => {
    jest.spyOn(notifications, 'permission').mockResolvedValue('undetermined');
    const ask = jest.spyOn(notifications, 'requestPermission');
    await planReminders(FAMILY);
    expect(scheduled).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it('removes them when the right is gone and keeps them without a network', async () => {
    server.reminders = [reminder('aaaa')];
    await planReminders(FAMILY);
    server.down = true;
    await planReminders(FAMILY);
    expect(scheduled).toHaveLength(1);
    server.down = false;
    server.status = 403;
    await planReminders(FAMILY);
    expect(scheduled).toEqual([]);
  });

  it('puts nothing back after a cancel that came during planning', async () => {
    server.reminders = [reminder('aaaa')];
    const planning = planReminders(FAMILY);
    await Promise.all([planning, cancelReminders()]);
    expect(scheduled).toEqual([]);
  });
});

describe('the session hook', () => {
  const signal = () => new AbortController().signal;

  it('registers the device and sends the zone of the phone when it differs', async () => {
    jest.spyOn(notifications, 'pushToken').mockResolvedValue('ExponentPushToken[x]');
    await reminderSession.signIn!(USER, signal());
    const patch = server.calls.find((call) => call.line === 'PATCH /me');
    expect(patch?.body).toMatchObject({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: 'uk',
    });
    expect(sent()).toContain('PUT /me/devices/current');
    await reminderSession.signOut!(signal());
    expect(order.at(-1)).toBe('cancel');
  });

  it('changes nothing once it has run out of time', async () => {
    const controller = new AbortController();
    controller.abort();
    await reminderSession.signIn!(USER, controller.signal);
    expect(sent().filter((line) => !line.startsWith('GET'))).toEqual([]);
    await reminderSession.signOut!(signal());
  });

  it('erases what was planned with a wipe', async () => {
    server.reminders = [reminder('aaaa')];
    await planReminders(FAMILY);
    await reminderSession.wipe!(signal());
    expect(scheduled).toEqual([]);
    expect(await secureStore.get(PLANNED_KEY)).toBeNull();
  });
});

describe('a tapped notification', () => {
  const families = (role: Role) => [{ familyId: FAMILY, role }];
  const push = { type: 'reminder', familyId: FAMILY };

  it('leads where the role has access, and nowhere without it', () => {
    expect(tapTarget(push, families('PARENT'), [CHILD])).toBe('/calendar');
    expect(tapTarget({ ...push, childId: CHILD, kind: 'VISIT' }, families('PARENT'), [CHILD])).toBe(
      `/child/${CHILD}/visits`,
    );
    expect(
      tapTarget({ ...push, childId: CHILD, kind: 'CHECKUP' }, families('PARENT'), [CHILD]),
    ).toBe(`/child/${CHILD}/vaccinations`);
    expect(tapTarget(push, families('RELATIVE'), [CHILD])).toBeNull();
    expect(tapTarget(push, [], [CHILD])).toBeNull();
    expect(tapTarget({ ...push, familyId: USER }, families('PARENT'), [CHILD])).toBeNull();
  });
});

describe('other roles', () => {
  it.each(['RELATIVE', 'NANNY'] as const)(
    'shows a %s no health and asks for none',
    async (role) => {
      server.role = role;
      await show(<CalendarEvents familyId={FAMILY} role={role} />);
      screen.getByText('Подій для вас поки немає');
      await show(<VaccinationsScreen childId={CHILD} />);
      await waitFor(() => screen.getByText(i18next.t('errors:FORBIDDEN')));
      expect(sent().filter((line) => /vaccinations|visits/.test(line))).toEqual([]);
    },
  );

  it('tells a relative that there are no reminders', async () => {
    server.role = 'RELATIVE';
    await show(<RemindersScreen />);
    await screen.findByText('Для вашої ролі нагадувань поки немає');
    await fireEvent.press(screen.getByRole('button', { name: i18next.t('actions.back') }));
  });
});
