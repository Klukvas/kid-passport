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
  async pickDocument(): Promise<PickedFile | null> {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return null;
    return {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? null,
      size: asset.size ?? null,
    };
  },
  shareFile: (uri: string) => Sharing.shareAsync(uri),
  shareText: async (message: string) => void (await Share.share({ message })),
  copy: async (text: string) => void (await Clipboard.setStringAsync(text)),
};
