import { type DatabaseDriver } from './types';

// Memory only: nothing is encrypted or persisted on the web test build.
const files = new Map<string, string>();

export const database: DatabaseDriver = {
  async open(name) {
    return {
      read: async () => files.get(name) ?? null,
      write: async (value) => void files.set(name, value),
    };
  },
  remove: async (name) => void files.delete(name),
  list: async () => [...files.keys()],
};
