import { type PickedFile } from './files';

const saved = new Set<string>();
let due = false;

export const files = {
  savePrivate: async (name: string): Promise<string> => {
    saved.add(`memory:${name}`);
    return `memory:${name}`;
  },
  deletePrivate: async (uri: string): Promise<void> => void saved.delete(uri),
  clearPrivate: async (): Promise<void> => saved.clear(),
  adopt: async (uri: string): Promise<string> => uri,
  discard: async (): Promise<void> => {},
  markErase: async (value: boolean): Promise<void> => void (due = value),
  eraseDue: async (): Promise<boolean> => due,
  pickDocument: async (): Promise<PickedFile | null> => null,
  shareFile: async (): Promise<void> => {},
  shareText: async (): Promise<void> => {},
  copy: async (text: string): Promise<void> => {
    await globalThis.navigator?.clipboard?.writeText(text);
  },
};
