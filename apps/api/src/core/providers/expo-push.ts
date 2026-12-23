import { type PushMessage, type PushProvider, type PushReceipt, type PushTicket } from './push.js';

/** Limits of the service per request. */
export const SEND_CHUNK = 100;
export const RECEIPT_CHUNK = 300;
/** Longer than the 10 s fetch gives a connection, so one that never opens is told from no answer. */
const TIMEOUT_MS = 20_000;

/** Errors raised before a byte of the request could leave. */
const NOT_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

interface ExpoResult {
  status?: unknown;
  id?: unknown;
  details?: { error?: unknown };
}

const failed: PushTicket = { status: 'failed', deviceNotRegistered: false };
const unknown: PushTicket = { status: 'unknown' };

const chunks = <T>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

function ticketOf(result: ExpoResult | undefined): PushTicket {
  if (result?.status === 'ok' && typeof result.id === 'string') {
    return { status: 'ok', ticketId: result.id };
  }
  if (result?.status !== 'error') return unknown;
  return {
    status: 'failed',
    deviceNotRegistered: result.details?.error === 'DeviceNotRegistered',
  };
}

/**
 * The Expo push API over fetch. The client of the vendor retries on its own and does not tell a
 * refused connection from a lost answer, which the "at most one notification" rule needs.
 */
export class ExpoPush implements PushProvider {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly accessToken?: string;

  constructor(options: { accessToken?: string; baseUrl?: string; timeoutMs?: number } = {}) {
    this.accessToken = options.accessToken;
    this.baseUrl = options.baseUrl ?? 'https://exp.host';
    this.timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  }

  async send(messages: readonly PushMessage[]): Promise<PushTicket[]> {
    const tickets: PushTicket[] = [];
    for (const chunk of chunks(messages, SEND_CHUNK)) {
      tickets.push(...(await this.sendChunk(chunk)));
    }
    return tickets;
  }

  /** Throws when the service does not answer: the caller asks again later. */
  async receipts(ticketIds: readonly string[]): Promise<PushReceipt[]> {
    const receipts: PushReceipt[] = [];
    for (const ids of chunks(ticketIds, RECEIPT_CHUNK)) {
      const response = await this.post('getReceipts', { ids });
      if (!response.ok) throw new Error(`push receipts: status ${response.status}`);
      const { data } = (await response.json()) as { data?: Record<string, ExpoResult | null> };
      for (const [ticketId, result] of Object.entries(data ?? {})) {
        const gone = result?.details?.error === 'DeviceNotRegistered';
        const status = result?.status === 'ok' ? 'ok' : gone ? 'device_not_registered' : 'error';
        receipts.push({ ticketId, status });
      }
    }
    return receipts;
  }

  private async sendChunk(messages: readonly PushMessage[]): Promise<PushTicket[]> {
    const all = (ticket: PushTicket) => messages.map(() => ticket);
    try {
      const response = await this.post('send', messages);
      // 4xx, 429 and 5xx: an explicit refusal.
      if (!response.ok) {
        await response.body?.cancel();
        return all(failed);
      }
      const { data } = (await response.json()) as { data?: unknown };
      if (!Array.isArray(data) || data.length !== messages.length) return all(unknown);
      return (data as ExpoResult[]).map(ticketOf);
    } catch (error) {
      const code = (error as { cause?: { code?: unknown } }).cause?.code;
      return all(typeof code === 'string' && NOT_CONNECTED.has(code) ? failed : unknown);
    }
  }

  private post(path: 'send' | 'getReceipts', body: unknown): Promise<Response> {
    return fetch(`${this.baseUrl}/--/api/v2/push/${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(this.accessToken && { Authorization: `Bearer ${this.accessToken}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: 'error',
    });
  }
}
