// Builds the web version of the app for end-to-end runs, with the component gallery.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

execFileSync(
  'npx',
  [
    'expo',
    'export',
    '--platform',
    'web',
    '--clear',
    '--output-dir',
    fileURLToPath(new URL('../dist/mobile', import.meta.url)),
  ],
  {
    cwd: fileURLToPath(new URL('../../apps/mobile', import.meta.url)),
    env: { ...process.env, CI: '1', EXPO_OFFLINE: '1', EXPO_PUBLIC_GALLERY: '1' },
    stdio: 'inherit',
  },
);
