import { type PickedFile } from './files';

const saved = new Set<string>();

export const files = {
  savePrivate: async (name: string): Promise<string> => {
    saved.add(`memory:${name}`);
    return `memory:${name}`;
  },
  deletePrivate: async (uri: string): Promise<void> => void saved.delete(uri),
  clearPrivate: async (): Promise<void> => saved.clear(),
  pickDocument: async (): Promise<PickedFile | null> => null,
  shareFile: async (): Promise<void> => {},
  shareText: async (): Promise<void> => {},
  copy: async (text: string): Promise<void> => {
    await globalThis.navigator?.clipboard?.writeText(text);
  },
};
