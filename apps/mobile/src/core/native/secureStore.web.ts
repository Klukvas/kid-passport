import { type KeyValueStore } from './types';

// Memory only: the web build is for tests and is not a secure storage.
const memory = new Map<string, string>();

export const secureStore: KeyValueStore = {
  get: async (key) => memory.get(key) ?? null,
  set: async (key, value) => void memory.set(key, value),
  delete: async (key) => void memory.delete(key),
};
