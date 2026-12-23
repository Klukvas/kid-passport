/** What a feature does when the account on this device changes. */
export interface SessionHook {
  /** Signed in: register the push token, log the purchase SDK in. */
  signIn?(userId: string): void | Promise<void>;
  /** The session is over, by choice or revoked: log out of SDKs, cancel local notifications. */
  signOut?(): void | Promise<void>;
  /** Everything of the account has to leave the device. */
  wipe?(): void | Promise<void>;
}

const HOOK_TIMEOUT_MS = 5000;
const hooks = new Map<string, SessionHook>();

export function registerSessionHook(id: string, hook: SessionHook): () => void {
  hooks.set(id, hook);
  return () => void hooks.delete(id);
}

/** A hook that fails or hangs is reported and left behind; the others still run. */
export async function runSessionHooks(
  event: keyof SessionHook,
  userId: string,
  onFailure: (id: string) => void,
): Promise<void> {
  await Promise.all(
    [...hooks].map(async ([id, hook]) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          (async () => hook[event]?.(userId))(),
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), HOOK_TIMEOUT_MS);
          }),
        ]);
      } catch {
        onFailure(id);
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}
