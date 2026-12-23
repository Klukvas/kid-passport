import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Loads the repository `.env`, if any. Variables already set in the process win. */
export function loadRootDotenv(): void {
  // Same depth from src/core/config and dist/core/config.
  const path = fileURLToPath(new URL('../../../../../.env', import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}
