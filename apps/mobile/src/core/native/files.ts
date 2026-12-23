import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
}

export const files = {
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
