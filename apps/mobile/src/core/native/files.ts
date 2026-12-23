import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
}

/** Not encrypted and not backed up; erased with every wipe. */
const privateDirectory = () => new Directory(Paths.cache, 'private');
/** Outside the private folder: it has to outlive the clearing of it. */
const eraseMark = () => new File(Paths.document, 'erase-due');
let picks = 0;
const safeName = (name: string) => name.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^\.+/, '_');

export const files = {
  async savePrivate(name: string, data: Uint8Array): Promise<string> {
    const directory = privateDirectory();
    directory.create({ intermediates: true, idempotent: true });
    const file = new File(directory, safeName(name));
    file.create({ overwrite: true });
    file.write(data);
    return file.uri;
  },
  async deletePrivate(uri: string): Promise<void> {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  async clearPrivate(): Promise<void> {
    const directory = privateDirectory();
    if (directory.exists) directory.delete();
  },
  /** Moves a file that a system picker left in the cache into the private folder. */
  async adopt(uri: string, name: string): Promise<string> {
    picks += 1;
    const folder = `${Date.now().toString(36)}-${picks}`;
    // A folder of its own keeps the name the share sheet shows.
    const directory = new Directory(privateDirectory(), folder);
    directory.create({ intermediates: true, idempotent: true });
    const target = new File(directory, safeName(name));
    try {
      await new File(uri).move(target);
    } catch (error) {
      await files.discard(uri);
      throw error;
    }
    return target.uri;
  },
  /** Deletes a picker's leftover. Anything outside the cache belongs to the user. */
  async discard(uri: string): Promise<void> {
    if (!uri.startsWith(Paths.cache.uri)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  /** Set when the session could not be removed from the keychain. */
  async markErase(due: boolean): Promise<void> {
    const mark = eraseMark();
    if (due) mark.create({ overwrite: true });
    else if (mark.exists) mark.delete();
  },
  async eraseDue(): Promise<boolean> {
    return eraseMark().exists;
  },
  async pickDocument(): Promise<PickedFile | null> {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return null;
    return {
      uri: await files.adopt(asset.uri, asset.name),
      name: asset.name,
      mimeType: asset.mimeType ?? null,
      size: asset.size ?? null,
    };
  },
  shareFile: (uri: string) => Sharing.shareAsync(uri),
  shareText: async (message: string) => void (await Share.share({ message })),
  copy: async (text: string) => void (await Clipboard.setStringAsync(text)),
};
