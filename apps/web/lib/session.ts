import { cookies } from 'next/headers';
import { cache } from 'react';

const API = process.env.API_INTERNAL_URL || 'http://127.0.0.1:3001';
const COOKIE = '__Host-kp_session';

/**
 * Whether the visitor's session still works; a cookie alone may be stale. Asked on the server so
 * that no page flashes the wrong state. Unreachable API counts as signed out.
 */
export const signedIn = cache(async (): Promise<boolean> => {
  const session = (await cookies()).get(COOKIE);
  if (!session) return false;
  try {
    const response = await fetch(`${API}/v1/auth/csrf`, {
      headers: { cookie: `${COOKIE}=${session.value}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
});
