/**
 * What a feature does when the account on this device changes. One event is handled after the
 * other. The signal aborts when a hook runs out of time: it must then change nothing.
 */
export interface SessionHook {
  /** Signed in: register the push token, log the purchase SDK in. */
  signIn?(userId: string, signal: AbortSignal): void | Promise<void>;
  /** The session is over, by choice or revoked: log out of SDKs, cancel local notifications. */
  signOut?(signal: AbortSignal): void | Promise<void>;
  /** Everything of the account has to leave the device. */
  wipe?(signal: AbortSignal): void | Promise<void>;
}

const HOOK_TIMEOUT_MS = 5000;
const hooks = new Map<string, SessionHook>();
let queue: Promise<unknown> = Promise.resolve();
/** Grows when a session ends: a sign-in asked for before that is no longer wanted. */
let ended = 0;
const signingIn = new Set<AbortController>();

export function registerSessionHook(id: string, hook: SessionHook): () => void {
  hooks.set(id, hook);
  return () => void hooks.delete(id);
}

async function run(
  event: keyof SessionHook,
  userId: string,
  onFailure: (id: string) => void,
  unwanted: () => boolean,
): Promise<void> {
  if (unwanted()) return;
  await Promise.all(
    [...hooks].map(async ([id, hook]) => {
      const controller = new AbortController();
      const { signal } = controller;
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (event === 'signIn') signingIn.add(controller);
      try {
        await Promise.race([
          (async () =>
            event === 'signIn' ? hook.signIn?.(userId, signal) : hook[event]?.(signal))(),
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
            timer = setTimeout(() => {
              controller.abort();
              reject(new Error('timeout'));
            }, HOOK_TIMEOUT_MS);
          }),
        ]);
      } catch {
        // A sign-in cut short because the session ended did not fail.
        if (!(event === 'signIn' && unwanted())) onFailure(id);
      } finally {
        clearTimeout(timer);
        signingIn.delete(controller);
      }
    }),
  );
}

/** A hook that fails or hangs is reported and left behind; the others still run. */
export function runSessionHooks(
  event: keyof SessionHook,
  userId: string,
  onFailure: (id: string) => void,
): Promise<void> {
  if (event !== 'signIn') {
    ended += 1;
    signingIn.forEach((controller) => controller.abort());
  }
  const asked = ended;
  const unwanted = () => event === 'signIn' && asked !== ended;
  const done = queue.then(() => run(event, userId, onFailure, unwanted));
  queue = done.catch(() => undefined);
  return done;
}
