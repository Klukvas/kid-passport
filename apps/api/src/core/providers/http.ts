import { ApiError } from '../http/errors.js';

const TIMEOUT_MS = 10_000;

/**
 * One JSON call to a payment provider. Null for 404. Every other failure is the same error: the
 * response body and the URL may hold personal data and must not reach a log.
 */
export async function providerJson(
  url: URL,
  headers: Record<string, string>,
  body?: object,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      // A redirect would carry the key to another host.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (response.ok) return await response.json();
  } catch {
    throw new ApiError('PROVIDER_UNAVAILABLE');
  }
  throw new ApiError('PROVIDER_UNAVAILABLE');
}
