import { registerSessionHook, runSessionHooks } from '../src/core/session/hooks';

afterEach(() => jest.useRealTimers());

it('runs the hooks of one session event after those of the one before', async () => {
  const calls: string[] = [];
  let finish = () => {};
  const unregister = registerSessionHook('push', {
    signOut: () =>
      new Promise<void>((resolve) => {
        finish = () => {
          calls.push('signed out');
          resolve();
        };
      }),
    signIn: () => void calls.push('signed in'),
  });
  const out = runSessionHooks('signOut', '', () => {});
  const into = runSessionHooks('signIn', 'user', () => {});
  await new Promise((resolve) => setImmediate(resolve));
  expect(calls).toEqual([]);
  finish();
  await Promise.all([out, into]);
  expect(calls).toEqual(['signed out', 'signed in']);
  unregister();
});

it('aborts a hook that outlives its time before the next session starts', async () => {
  jest.useFakeTimers();
  const calls: string[] = [];
  let late: AbortSignal | undefined;
  const unregister = registerSessionHook('slow', {
    signOut: (signal) => {
      late = signal;
      return new Promise<void>(() => {});
    },
    signIn: () => void calls.push(`aborted before: ${late?.aborted}`),
  });
  void runSessionHooks('signOut', '', () => {});
  const into = runSessionHooks('signIn', 'user', () => {});
  await jest.advanceTimersByTimeAsync(11_000);
  await into;
  expect(calls).toEqual(['aborted before: true']);
  unregister();
});
