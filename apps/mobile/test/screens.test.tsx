import '../src/core/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import LanguageScreen from '../app/settings/language';
import { covered, locked } from '../src/core/lock/useAppLock';
import { session } from '../src/core/services';
import { textScaleOverride } from '../src/core/theme';
import { textStyle } from '../src/ui/AppText';
import { Checkbox } from '../src/ui/Checkbox';
import { coverTone } from '../src/ui/coverTones';
import { Screen } from '../src/ui/Screen';
import { Sheet } from '../src/ui/Sheet';
import { ToastProvider, useToast } from '../src/ui/Toast';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 375, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = (ui: ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);

beforeEach(async () => {
  await act(async () => {
    textScaleOverride.set(1);
    locked.set(false);
    covered.set(false);
    onlineManager.setOnline(true);
  });
});

function insideScroll(testID: string): boolean {
  let node = screen.getByTestId(testID).parent;
  while (node) {
    if (String(node.type).includes('ScrollView')) return true;
    node = node.parent;
  }
  return false;
}

// The test window is wider than a phone, as a tablet is.
const phone = () =>
  jest
    .spyOn(jest.requireActual('react-native'), 'useWindowDimensions')
    .mockReturnValue({ width: 375, height: 800, scale: 2, fontScale: 1 });

it.each([
  [1, false],
  [2, true],
])('at %sx text the footer scrolls with the content: %s', async (scale, scrolls) => {
  const window = phone();
  await act(async () => textScaleOverride.set(scale));
  await show(
    <Screen title="Title" footer={<Text>Action</Text>}>
      <Text>Body</Text>
    </Screen>,
  );
  expect(insideScroll('screen-footer')).toBe(scrolls);
  window.mockRestore();
});

it('promises saved data only to someone who is signed in', async () => {
  await act(async () => {
    await session.load();
    onlineManager.setOnline(false);
  });
  await show(<Screen title="Title" />);
  expect(screen.queryByRole('status')).toBeNull();
});

it('offers the languages as radio buttons', async () => {
  await show(<LanguageScreen />);
  const radios = screen.getAllByRole('radio');
  expect(radios).toHaveLength(4);
  expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Polski' })).toBeNull();
});

const sheet = () => (
  <Sheet visible onClose={() => {}} title="Secret">
    <Text>Body</Text>
  </Sheet>
);

it('takes a sheet away from under the lock', async () => {
  await show(sheet());
  expect(screen.getByText('Secret')).toBeTruthy();
  await act(async () => locked.set(true));
  expect(screen.queryByText('Secret')).toBeNull();
});

// iOS turns the app inactive for a permission prompt: what the sheet started must survive it.
it('only hides a sheet from sight under the privacy cover', async () => {
  let mounts = 0;
  function Probe() {
    useEffect(() => void (mounts += 1), []);
    return <Text>Body</Text>;
  }
  await show(
    <Sheet visible onClose={() => {}} title="Secret">
      <Probe />
    </Sheet>,
  );
  await act(async () => covered.set(true));
  expect(screen.queryByText('Body')).toBeNull();
  expect(screen.getByText('Body', { includeHiddenElements: true })).not.toBeVisible();
  await act(async () => covered.set(false));
  expect(screen.getByText('Body')).toBeVisible();
  expect(mounts).toBe(1);
});

it.each([
  ['the lock', locked],
  ['the privacy cover', covered],
])('hides a toast under %s', async (_name, value) => {
  function Show() {
    const toast = useToast();
    useEffect(() => toast({ message: 'Anna saved', tone: 'error' }), [toast]);
    return null;
  }
  await show(
    <ToastProvider>
      <Show />
    </ToastProvider>,
  );
  expect(screen.getByText('Anna saved')).toBeTruthy();
  await act(async () => value.set(true));
  expect(screen.queryByText('Anna saved')).toBeNull();
  await act(async () => value.set(false));
  expect(screen.getByText('Anna saved')).toBeTruthy();
});

it('shows a disabled checkbox as disabled', async () => {
  await show(<Checkbox label="Lock" checked={false} disabled onChange={() => {}} />);
  expect(screen.getByRole('checkbox')).toBeDisabled();
});

it('keeps headlines small enough for long words and the ink cover dark', () => {
  expect(textStyle('title', 2).fontSize).toBe(textStyle('title', 1.6).fontSize);
  expect(coverTone(3, 'dark').face).toBe('surfaceAlt');
  expect(coverTone(3, 'light').face).toBe('ink');
});
