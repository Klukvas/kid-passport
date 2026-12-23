import { existsSync } from 'node:fs';

const preinstalled = '/opt/pw-browsers/chromium';

/** Browsers are preinstalled in the build environment; nothing is downloaded. */
export const launchOptions = existsSync(preinstalled) ? { executablePath: preinstalled } : {};
