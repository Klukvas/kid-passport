import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export interface Photo {
  uri: string;
  mimeType: 'image/jpeg';
}

const MAX_WIDTH = 2000;

/** Re-encoding turns HEIC into JPEG, limits the size and drops the location tag. */
async function normalise(result: ImagePicker.ImagePickerResult): Promise<Photo | null> {
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > MAX_WIDTH) context.resize({ width: MAX_WIDTH });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  return { uri: saved.uri, mimeType: 'image/jpeg' };
}

export const camera = {
  async takePhoto(): Promise<Photo | null> {
    // A refusal is not a cancelled picture: the screen has to say what to do.
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      throw new Error('camera permission denied');
    }
    return normalise(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] }));
  },
  async pickPhoto(): Promise<Photo | null> {
    return normalise(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] }));
  },
};
