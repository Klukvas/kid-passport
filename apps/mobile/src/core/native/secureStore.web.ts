import { type KeyValueStore } from './types';

// Memory only: the web build is for tests and is not a secure storage.
const memory = new Map<string, string>();

export const secureStore: KeyValueStore = {
  get: async (key) => {
    // Lets an end-to-end run show what an unreadable keychain looks like.
    if ((globalThis as { kpBrokenKeychain?: boolean }).kpBrokenKeychain) {
      throw new Error('keychain');
    }
    return memory.get(key) ?? null;
  },
  set: async (key, value) => void memory.set(key, value),
  delete: async (key) => void memory.delete(key),
};
