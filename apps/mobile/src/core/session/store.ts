import { userSchema, tokenPairSchema, type TokenPair, type User } from '@kp/shared';
import { z } from 'zod';
import { type ApiSession } from '../api/client';
import { type KeyValueStore } from '../native/types';

const KEY = 'kp.session';
const storedSchema = z.object({ tokens: tokenPairSchema, user: userSchema });

export interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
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

  const persist = (pair: TokenPair, user: User) =>
    store.set(KEY, JSON.stringify({ tokens: pair, user }));

  const api: ApiSession = {
    generation: () => generation,
    tokens: () => tokens,
    async saveTokens(pair) {
      tokens = pair;
      if (state.user) await persist(pair, state.user);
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
      let stored: z.infer<typeof storedSchema> | null;
      try {
        const raw = await store.get(KEY);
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
      tokens = pair;
      await persist(pair, user);
      publish({ status: 'signedIn', user });
    },
    async clear(): Promise<void> {
      // Synchronous first: responses still in flight must see a new generation.
      generation += 1;
      tokens = null;
      publish({ status: 'signedOut', user: null });
      await store.delete(KEY);
    },
  };
}
