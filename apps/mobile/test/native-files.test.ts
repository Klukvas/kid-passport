// The real wrappers over an in-memory file system, so that their own code runs.
import { camera } from '../src/core/native/camera';
import { files } from '../src/core/native/files';

jest.unmock('../src/core/native/files');
jest.unmock('../src/core/native/camera');

const mockDisk = new Set<string>();

jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
  class Entry {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return [...mockDisk].some((path) => path === this.uri || path.startsWith(`${this.uri}/`));
    }
    delete() {
      if (!this.exists) throw new Error('missing');
      for (const path of mockDisk) {
        if (path === this.uri || path.startsWith(`${this.uri}/`)) mockDisk.delete(path);
      }
    }
  }
  class File extends Entry {
    create() {
      mockDisk.add(this.uri);
    }
    write() {}
    async move(target: { uri: string }) {
      if (!mockDisk.delete(this.uri)) throw new Error('missing');
      mockDisk.add(target.uri);
      this.uri = target.uri;
    }
  }
  class Directory extends Entry {
    create() {}
  }
  return {
    File,
    Directory,
    Paths: { cache: { uri: 'file:///cache' }, document: { uri: 'file:///documents' } },
  };
});

const mockFile = (uri: string) => {
  mockDisk.add(uri);
  return uri;
};
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({
    canceled: false,
    assets: [{ uri: mockFile('file:///cache/DocumentPicker/1.pdf'), name: 'blood test.pdf' }],
  }),
}));
jest.mock('expo-image-picker', () => {
  const answer = async () => ({
    canceled: false,
    assets: [{ uri: mockFile('file:///cache/ImagePicker/raw.heic'), width: 4000 }],
  });
  return {
    requestCameraPermissionsAsync: async () => ({ granted: true }),
    launchCameraAsync: answer,
    launchImageLibraryAsync: answer,
  };
});
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      resize: () => {},
      renderAsync: async () => ({
        saveAsync: async () => ({ uri: mockFile('file:///cache/ImageManipulator/out.jpg') }),
      }),
    }),
  },
}));
jest.mock('expo-clipboard', () => ({}));
jest.mock('expo-sharing', () => ({}));

beforeEach(() => mockDisk.clear());

const privately = /^file:\/\/\/cache\/private\//;

it('keeps a picked document only in the private folder', async () => {
  const picked = await files.pickDocument();
  expect(picked?.uri).toMatch(privately);
  expect(picked?.uri).toMatch(/blood_test\.pdf$/);
  expect([...mockDisk]).toEqual([picked?.uri]);
});

it.each(['takePhoto', 'pickPhoto'] as const)('%s leaves one private JPEG', async (how) => {
  const photo = await camera[how]();
  expect(photo?.uri).toMatch(privately);
  expect([...mockDisk]).toEqual([photo?.uri]);
});

it('clears saved and picked files together', async () => {
  await files.savePrivate('a.pdf', new Uint8Array([1]));
  await files.pickDocument();
  await files.clearPrivate();
  expect([...mockDisk]).toEqual([]);
});

it('remembers that an erase is due outside the private folder', async () => {
  await files.markErase(true);
  await files.clearPrivate();
  expect(await files.eraseDue()).toBe(true);
  await files.markErase(false);
  expect(await files.eraseDue()).toBe(false);
});
