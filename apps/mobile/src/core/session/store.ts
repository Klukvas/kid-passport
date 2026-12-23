import { userSchema, tokenPairSchema, type TokenPair, type User } from '@kp/shared';
import { z } from 'zod';
import { type ApiSession } from '../api/client';
import { type KeyValueStore } from '../native/types';

const KEY = 'kp.session';
const storedSchema = z.object({ tokens: tokenPairSchema, user: userSchema });

export interface SessionState {
  /** `unavailable`: the keychain could not be read, which says nothing about the session. */
  status: 'loading' | 'signedOut' | 'signedIn' | 'unavailable';
  user: User | null;
}

export function createSessionStore(store: KeyValueStore) {
  let state: SessionState = { status: 'loading', user: null };
  let tokens: TokenPair | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();

  function publish(next: SessionState): void {
    state = next;
    listeners.forEach((listener) => listener());
  }

  // One store operation at a time: a slow write must not finish after a later delete.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }
  const persist = (pair: TokenPair, user: User) =>
    serial(() => store.set(KEY, JSON.stringify({ tokens: pair, user })));

  const api: ApiSession = {
    generation: () => generation,
    tokens: () => tokens,
    async saveTokens(pair) {
      const current = generation;
      // Stored before use: a token that is used but lost would end the session.
      if (state.user) await persist(pair, state.user);
      if (current === generation) tokens = pair;
    },
  };

  return {
    ...api,
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async load(): Promise<void> {
      let raw: string | null;
      try {
        raw = await store.get(KEY);
      } catch {
        publish({ status: 'unavailable', user: null });
        return;
      }
      let stored: z.infer<typeof storedSchema> | null;
      try {
        stored = raw ? storedSchema.parse(JSON.parse(raw)) : null;
      } catch {
        stored = null;
      }
      tokens = stored?.tokens ?? null;
      publish(
        stored ? { status: 'signedIn', user: stored.user } : { status: 'signedOut', user: null },
      );
    },
    async start(pair: TokenPair, user: User): Promise<void> {
      generation += 1;
      const current = generation;
      tokens = null;
      await persist(pair, user);
      if (current !== generation) return;
      tokens = pair;
      publish({ status: 'signedIn', user });
    },
    async clear(): Promise<void> {
      // Synchronous first: responses still in flight must see a new generation.
      generation += 1;
      tokens = null;
      publish({ status: 'signedOut', user: null });
      await serial(() => store.delete(KEY));
    },
  };
}
