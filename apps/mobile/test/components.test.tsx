import '../src/core/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { textScaleOverride } from '../src/core/theme';
import { BookOpen } from 'lucide-react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button } from '../src/ui/Button';
import { Checkbox } from '../src/ui/Checkbox';
import { ChildCoverCard } from '../src/ui/ChildCard';
import { CodeField } from '../src/ui/CodeField';
import { EmptyState } from '../src/ui/EmptyState';
import { ListRow } from '../src/ui/ListRow';
import { Segmented } from '../src/ui/Segmented';
import { StampList, stampTilt } from '../src/ui/Stamp';
import { TabBar } from '../src/ui/TabBar';
import { TextField } from '../src/ui/TextField';

const noop = () => {};

// The test environment reports a large system font, which switches lists to the plain layout.
beforeAll(() => textScaleOverride.set(1));

function Code({ length, onCode }: { length: 6 | 12; onCode: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <CodeField
      label="Code"
      length={length}
      value={code}
      onChange={(next) => {
        setCode(next);
        onCode(next);
      }}
    />
  );
}

it.each([
  [6, '12 34-56 78', '123456'],
  [12, '1234 5678 9012', '123456789012'],
] as const)('code field of %i takes a paste and offers autofill', async (length, paste, code) => {
  const onCode = jest.fn();
  await render(<Code length={length} onCode={onCode} />);
  const input = screen.getByLabelText('Code');
  expect(input.props.textContentType).toBe('oneTimeCode');
  expect(input.props.autoComplete).toBe('one-time-code');
  expect(input.props.maxLength).toBeUndefined();
  await fireEvent.changeText(input, paste);
  expect(onCode).toHaveBeenLastCalledWith(code);
});

it('button reports its state and ignores presses while loading', async () => {
  const press = jest.fn();
  await render(<Button label="Save" loading loadingLabel="Saving" onPress={press} />);
  const button = screen.getByRole('button', { name: 'Saving' });
  expect(button).toBeBusy();
  expect(button).toBeDisabled();
  await fireEvent.press(button);
  expect(press).not.toHaveBeenCalled();
});

it('consent starts unchecked and the whole block toggles it', async () => {
  const change = jest.fn();
  await render(<Checkbox label="Consent" description="Text" checked={false} onChange={change} />);
  const box = screen.getByRole('checkbox', { name: 'Consent Text' });
  expect(box).not.toBeChecked();
  await fireEvent.press(screen.getByText('Text'));
  expect(change).toHaveBeenCalledWith(true);
});

it('field announces its label and error', async () => {
  await render(<TextField label="E-mail" error="Wrong" value="x" onChangeText={noop} />);
  expect(screen.getByLabelText('E-mail')).toBeTruthy();
  expect(screen.getByRole('alert')).toHaveTextContent('Wrong');
});

it('segments are radios', async () => {
  await render(
    <Segmented
      label="Calendar"
      value="a"
      onChange={noop}
      options={[
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ]}
    />,
  );
  expect(screen.getByRole('radio', { name: 'A' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'B' })).not.toBeChecked();
});

it('child cover is one button that joins name, age and badges', async () => {
  await render(
    <ChildCoverCard
      name="Ann"
      age="6 years"
      position={0}
      badges={[{ label: 'Allergy', warning: true }]}
      readOnly
      onPress={noop}
    />,
  );
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByRole('button')).toHaveAccessibleName(/^Ann, 6 years, Allergy, /);
  expect(screen.getByText('Ann').props.numberOfLines).toBeUndefined();
});

it('only rows that lead somewhere are buttons', async () => {
  await render(
    <>
      <ListRow title="Open" onPress={noop} />
      <ListRow title="Info" />
      <ListRow title="Locked" lockedReason="No access" onPress={noop} />
    </>,
  );
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

it('empty state has a heading and an action', async () => {
  await render(
    <EmptyState icon={BookOpen} title="Nothing" action={{ label: 'Add', onPress: noop }} />,
  );
  expect(screen.getByRole('heading', { name: 'Nothing' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
});

it('tabs expose the selected one', async () => {
  const items = [
    { key: 'a', label: 'Home', icon: BookOpen, selected: true, onPress: noop },
    { key: 'b', label: 'Family', icon: BookOpen, selected: false, onPress: noop },
  ];
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 375, height: 800 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <TabBar items={items} />
    </SafeAreaProvider>,
  );
  expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
  expect(screen.getByRole('tab', { name: 'Family' })).not.toBeSelected();
});

it('large text turns stamps into a plain list', async () => {
  textScaleOverride.set(2);
  await render(<StampList records={[{ id: 'a', name: 'MMR', date: '2021-04-20' }]} />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByText('MMR')).toBeTruthy();
  textScaleOverride.set(1);
});

it('stamps read as one sentence and keep their tilt', async () => {
  await render(<StampList records={[{ id: 'a', name: 'MMR', date: '2021-04-20' }]} />);
  expect(screen.getByRole('img')).toHaveAccessibleName(/^Done: MMR, 04\/20\/2021$/);
  expect(stampTilt('a')).toBe(stampTilt('a'));
  expect(Math.abs(stampTilt('record'))).toBeLessThanOrEqual(4);
});
