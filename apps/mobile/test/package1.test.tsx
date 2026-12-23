import i18next from 'i18next';
import '../src/core/i18n';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { type ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { restoreQueries, saveQueries } from '../src/core/access/persist';
import { database } from '../src/core/native/database';
import { screenCapture } from '../src/core/native/screenCapture';
import { lockEnabled } from '../src/core/lock/useAppLock';
import { familyCache, queryClient, session } from '../src/core/services';
import { runSessionHooks, registerSessionHook } from '../src/core/session/hooks';
import { slotsFor } from '../src/core/slots/registry';
import { ChildScreen } from '../src/features/child/ChildScreen';
import { base64 } from '../src/features/child/photo';
import { CardScreen } from '../src/features/emergency/CardScreen';
import { refreshCards } from '../src/features/emergency/data';
import { HomeScreen } from '../src/features/home/HomeScreen';
import { AllergiesStep } from '../src/features/onboarding/AllergiesStep';
import {
  forgetResume,
  onboardingSteps,
  saveProgress,
  takeResume,
} from '../src/features/onboarding/progress';
import { protectWhileLockIsOn } from '../src/features/settings/screenProtection';
import { upcomingOf } from '../src/features/visits/data';
import { parseTime } from '../src/features/visits/time';
import { reread } from '../src/features/home/reread';

const mockRouter = {
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
  canGoBack: () => true,
};
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
  useRouter: () => mockRouter,
  Redirect: () => null,
}));

const FAMILY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHILD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ITEM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const NOW = '2026-01-10T10:00:00.000Z';

type Role = 'PARENT' | 'RELATIVE' | 'NANNY';

/** The part of the API the screens of this package read, answering as the role allows. */
const server = {
  role: 'PARENT' as Role,
  version: 1,
  down: false,
  consented: true,
  allergen: 'Арахіс',
  calls: [] as string[],
};

const summary = {
  id: CHILD,
  firstName: 'Марко',
  hasPhoto: false,
  age: { years: 4, months: 0 },
  status: 'ACTIVE',
  writable: true,
};

function answer(method: string, path: string): [number, unknown] {
  const parent = server.role === 'PARENT';
  const denied: [number, unknown] = [403, { error: { code: 'FORBIDDEN', requestId: 'r' } }];
  if (path === '/me/access') {
    return [
      200,
      {
        families: [
          {
            familyId: FAMILY,
            name: null,
            role: server.role,
            isOwner: parent,
            version: server.version,
            expiresAt: null,
          },
        ],
      },
    ];
  }
  if (path === `/families/${FAMILY}`) {
    return [
      200,
      {
        id: FAMILY,
        name: null,
        status: 'ACTIVE',
        role: server.role,
        isOwner: parent,
        createdAt: NOW,
      },
    ];
  }
  if (path.endsWith('/children')) {
    const detail = {
      ...summary,
      lastName: null,
      birthDate: '2022-05-04',
      sex: null,
      calendarCountry: 'UA',
      calendarVariant: null,
      bloodGroup: 'A+',
      notes: 'private note',
    };
    return [200, { children: [parent ? detail : summary] }];
  }
  if (path.endsWith('/allergies')) {
    if (method === 'POST') return [200, {}];
    const item = {
      id: ITEM,
      position: 0,
      updatedAt: NOW,
      allergen: server.allergen,
      reaction: null,
      action: 'дзвонити 103',
    };
    return [200, { allergies: [item] }];
  }
  if (path.endsWith('/emergency-card')) {
    const card = {
      childId: CHILD,
      firstName: 'Марко',
      hasPhoto: false,
      allergies: [{ allergen: 'Арахіс', reaction: null, action: 'дзвонити 103' }],
      contacts: [{ name: 'Оксана', relationKey: 'mother', phone: '+380000000001' }],
      updatedAt: NOW,
    };
    return [
      200,
      server.role === 'RELATIVE'
        ? { view: 'reduced', ...card }
        : {
            view: 'full',
            ...card,
            medications: [{ name: 'Вітамін D', dosage: null }],
            bloodGroup: 'A+',
          },
    ];
  }
  if (path.endsWith('/consents')) {
    if (method === 'POST') {
      server.consented = true;
      const granted = {
        userId: USER,
        kind: 'HEALTH_DATA',
        textVersion: 'draft-1',
        locale: 'uk',
        grantedAt: NOW,
        withdrawnAt: null,
      };
      return [200, granted];
    }
    const consents = server.consented
      ? [
          {
            userId: USER,
            kind: 'HEALTH_DATA',
            textVersion: 'draft-1',
            locale: 'uk',
            grantedAt: NOW,
            withdrawnAt: null,
          },
        ]
      : [];
    return [200, { consents }];
  }
  if (path.endsWith('/visits')) {
    if (!parent) return denied;
    const visit = {
      id: ITEM,
      visitOn: '2026-01-02',
      visitTime: null,
      doctorId: null,
      reason: 'secret reason',
      prescriptions: null,
      nextVisitOn: '2099-03-04',
      nextVisitTime: null,
      documentIds: [],
    };
    return [200, { visits: [visit] }];
  }
  if (path.endsWith('/vaccinations')) {
    const empty = { calendar: null, items: [], otherRecords: [], recommended: [] };
    return parent ? [200, empty] : denied;
  }
  if (path.endsWith('/doctors')) return parent ? [200, { doctors: [] }] : denied;
  if (path.endsWith('/emergency-contacts')) return [200, { contacts: [] }];
  if (path.endsWith('/emergency-links')) return parent ? [200, { links: [] }] : denied;
  return [404, { error: { code: 'NOT_FOUND', requestId: 'r' } }];
}

const fakeFetch = jest.fn(async (input: string, init: { method: string }) => {
  if (server.down) throw new TypeError('network');
  const path = input.slice(input.indexOf('/v1') + 3);
  server.calls.push(`${init.method} ${path}`);
  const [status, body] = answer(init.method, path);
  const access = `${FAMILY}:${server.version}:${server.role}`;
  return {
    status,
    text: async () => JSON.stringify(body),
    headers: { get: (name: string) => (name === 'X-KP-Access' ? access : null) },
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

const disk = async () => (await database.open(`kp-${FAMILY}.db`, ''))!.read();

beforeAll(async () => {
  await i18next.changeLanguage('uk');
  globalThis.fetch = fakeFetch as unknown as typeof fetch;
  for (const { id, hook } of slotsFor('session')) registerSessionHook(id, hook);
});

beforeEach(async () => {
  Object.assign(server, { role: 'PARENT', version: 1, down: false, consented: true, calls: [] });
  server.allergen = 'Арахіс';
  jest.clearAllMocks();
  forgetResume();
  onlineManager.setOnline(true);
  queryClient.clear();
  await familyCache.wipeAll();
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

afterEach(() => queryClient.clear());

describe('what a role sees', () => {
  it.each(['RELATIVE', 'NANNY'] as const)(
    'gives a %s the card and the allergies, with no teaser for the rest',
    async (role) => {
      server.role = role;
      await show(<ChildScreen childId={CHILD} />);
      await screen.findByRole('button', { name: /^Алергії, Арахіс/ });
      expect(screen.getByRole('button', { name: 'Екстрена картка' })).toBeTruthy();
      for (const hidden of [/^Лікарі та візити/, /^Ліки та особливості/, 'Дані дитини']) {
        expect(screen.queryByRole('button', { name: hidden })).toBeNull();
      }
      expect(screen.queryByText('Група крові')).toBeNull();
      expect(server.calls.filter((call) => /visits|doctors|medications/.test(call))).toEqual([]);
    },
  );

  it('gives a parent every section', async () => {
    await show(<ChildScreen childId={CHILD} />);
    await screen.findByRole('button', { name: /^Лікарі та візити/ });
    expect(screen.getByRole('button', { name: /^Ліки та особливості/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Дані дитини' })).toBeTruthy();
  });

  it.each([
    ['RELATIVE', false],
    ['NANNY', true],
  ] as const)('shows a %s the card her role gets, without links', async (role, medicines) => {
    server.role = role;
    await show(<CardScreen childId={CHILD} />);
    await screen.findByText('Арахіс');
    expect(screen.queryByText('Вітамін D') !== null).toBe(medicines);
    expect(screen.queryByText('Посилання та QR-код')).toBeNull();
  });
});

it('wipes what the parent saw once the role changes', async () => {
  await show(<HomeScreen />);
  await screen.findByText('Найближчі події');
  await screen.findByText(/Візит до лікаря, Марко/);
  await waitFor(() =>
    expect(queryClient.getQueryData(['family', FAMILY, 'emergencyCard', CHILD])).toBeTruthy(),
  );
  await saveQueries(queryClient, familyCache);
  const before = await disk();
  expect(before).toContain('private note');
  expect(before).toContain('2099-03-04');
  // Only dates of visits are kept, nothing that was said at them.
  expect(before).not.toContain('secret reason');

  server.role = 'RELATIVE';
  server.version = 2;
  await act(async () => {
    await queryClient.refetchQueries({ queryKey: ['family', FAMILY, 'children'] });
  });
  await waitFor(() => expect(screen.queryByText('Найближчі події')).toBeNull());
  await waitFor(() =>
    expect(queryClient.getQueryData(['family', FAMILY, 'children'])).toBeTruthy(),
  );
  await act(async () => saveQueries(queryClient, familyCache));
  const after = (await disk()) ?? '';
  for (const secret of ['private note', '2099-03-04', 'Вітамін D']) {
    expect(after).not.toContain(secret);
    expect(
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(secret);
  }
});

it('opens the card from the saved copy with no network', async () => {
  await refreshCards(FAMILY, [CHILD]);
  await saveQueries(queryClient, familyCache);
  // A restart without a network: memory is empty, the disk is not.
  queryClient.clear();
  server.down = true;
  onlineManager.setOnline(false);
  await restoreQueries(queryClient, familyCache);
  await show(<CardScreen childId={CHILD} />);
  expect(await screen.findByText('Арахіс')).toBeTruthy();
  expect(screen.getByText('дзвонити 103')).toBeTruthy();
  expect(screen.getByText(/Доступна без інтернету/)).toBeTruthy();
});

it('keeps the saved card when refreshing it fails on the way', async () => {
  await refreshCards(FAMILY, [CHILD]);
  server.down = true;
  await refreshCards(FAMILY, [CHILD]);
  await saveQueries(queryClient, familyCache);
  expect(await disk()).toContain('Арахіс');
});

describe('consent in onboarding', () => {
  const start = async () => {
    server.consented = false;
    await saveProgress({ userId: USER, familyId: FAMILY, childId: CHILD, step: 'allergies' });
    await show(<AllergiesStep />);
    await screen.findByRole('checkbox');
    await fireEvent.changeText(screen.getByLabelText('На що'), 'Мед');
  };
  const sent = () => server.calls.filter((call) => call.startsWith('POST'));

  it('sends nothing medical without the tick', async () => {
    await start();
    expect(screen.getByRole('checkbox', { checked: false })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Далі' }));
    expect(await screen.findByText(/потрібна ваша згода/)).toBeTruthy();
    expect(sent()).toEqual([]);
  });

  it('records the consent before the first medical write, once', async () => {
    await start();
    await fireEvent.press(screen.getByRole('checkbox'));
    const next = screen.getByRole('button', { name: 'Далі' });
    await fireEvent.press(next);
    await fireEvent.press(next);
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/(onboarding)/vaccinations'));
    expect(sent()).toEqual([
      `POST /families/${FAMILY}/consents`,
      `POST /families/${FAMILY}/children/${CHILD}/allergies`,
    ]);
  });
});

describe('resuming the onboarding', () => {
  const step = { userId: USER, familyId: FAMILY, childId: CHILD, step: 'doctors' } as const;

  it('returns to the unfinished step once after a restart', async () => {
    await saveProgress(step);
    forgetResume();
    await show(<HomeScreen />);
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/(onboarding)/doctors'));
    await expect(takeResume(USER)).resolves.toBeNull();
  });

  it('does not offer the step of another account, or after a wipe', async () => {
    await saveProgress(step);
    forgetResume();
    await expect(takeResume('someone else')).resolves.toBeNull();
    await runSessionHooks('wipe', '', () => {});
    forgetResume();
    await expect(takeResume(USER)).resolves.toBeNull();
  });

  it('leaves out the steps no feature has plugged in yet', () => {
    expect(onboardingSteps()).toEqual(['child', 'allergies', 'vaccinations', 'doctors']);
  });
});

it('lists only dates to come, without what was said at the visit', () => {
  const base = {
    visitTime: null,
    doctorId: null,
    reason: 'r',
    prescriptions: 'p',
    documentIds: [],
  };
  const visits = [
    { ...base, id: '1', visitOn: '2026-05-01', nextVisitOn: null, nextVisitTime: null },
    { ...base, id: '2', visitOn: '2026-04-10', nextVisitOn: '2026-04-10', nextVisitTime: null },
    { ...base, id: '3', visitOn: '2026-01-01', nextVisitOn: '2026-02-01', nextVisitTime: null },
  ];
  expect(upcomingOf(visits, '2026-04-10')).toEqual([
    { visitId: '2', date: '2026-04-10', time: null, doctorId: null },
    { visitId: '1', date: '2026-05-01', time: null, doctorId: null },
  ]);
});

it('encodes a downloaded photo', () => {
  for (const text of ['', 'a', 'ab', 'abc', 'abcd']) {
    const bytes = Uint8Array.from(Buffer.from(text));
    expect(base64(bytes.buffer)).toBe(Buffer.from(text).toString('base64'));
  }
});

it('forbids screenshots on Android while the app lock is on', () => {
  const prevent = jest.spyOn(screenCapture, 'prevent');
  const allow = jest.spyOn(screenCapture, 'allow');
  lockEnabled.set(false);
  const stop = protectWhileLockIsOn('android');
  lockEnabled.set(true);
  expect(prevent).toHaveBeenCalledTimes(1);
  lockEnabled.set(false);
  expect(allow).toHaveBeenCalledTimes(2);
  stop();
  protectWhileLockIsOn('ios');
  lockEnabled.set(true);
  expect(prevent).toHaveBeenCalledTimes(1);
  lockEnabled.set(false);
});

describe('home reading again', () => {
  const reads = () => server.calls.map((call) => call.split('/').pop());

  it('asks nothing while the data is fresh, and everything but the cards on a pull', async () => {
    await show(<HomeScreen />);
    await screen.findByText(/Алергія: Арахіс/);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    server.calls = [];
    await act(() => reread(FAMILY, false));
    expect(server.calls).toEqual([]);
    await act(() => reread(FAMILY, true));
    expect(reads()).toEqual(expect.arrayContaining(['children', 'allergies', 'visits']));
    // Nothing on the card changed, so no view of it is logged.
    expect(reads()).not.toContain('emergency-card');
  });

  it('reads on return what is older than half a minute, and the card only if it changed', async () => {
    await show(<HomeScreen />);
    await screen.findByText(/Алергія: Арахіс/);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 40_000);
    server.calls = [];
    await act(() => reread(FAMILY, false));
    expect(reads()).toContain('allergies');
    expect(reads()).not.toContain('emergency-card');
    server.allergen = 'Мед';
    later.mockReturnValue(Date.now() + 80_000);
    await act(() => reread(FAMILY, false));
    expect(reads()).toContain('emergency-card');
    later.mockRestore();
  });
});

it('reads a time however it is typed, and nothing that is not a time', () => {
  for (const typed of ['930', '0930', '9:30', '09.30', '9 30', ' 9-30 ']) {
    expect(parseTime(typed)).toBe('09:30');
  }
  for (const typed of ['', '9', '2460', '24:00', '12:60', 'noon', '12:3']) {
    expect(parseTime(typed)).toBeNull();
  }
});
