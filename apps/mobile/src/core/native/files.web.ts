import { type PickedFile } from './files';

export const files = {
  pickDocument: async (): Promise<PickedFile | null> => null,
  shareFile: async (): Promise<void> => {},
  shareText: async (): Promise<void> => {},
  copy: async (text: string): Promise<void> => {
    await globalThis.navigator?.clipboard?.writeText(text);
  },
};
