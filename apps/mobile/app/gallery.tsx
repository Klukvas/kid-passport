import { Redirect } from 'expo-router';
import { type ComponentType } from 'react';

// Written out so that Metro can drop the require, and the gallery with it, from production.
const Gallery: ComponentType | null =
  __DEV__ || process.env.EXPO_PUBLIC_GALLERY === '1'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('../src/dev/Gallery') as { Gallery: ComponentType }).Gallery
    : null;

export default function GalleryScreen() {
  return Gallery ? <Gallery /> : <Redirect href="/" />;
}
