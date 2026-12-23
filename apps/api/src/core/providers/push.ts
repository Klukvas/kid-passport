export const PUSH = Symbol('PUSH');

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

/**
 * `failed`: the service definitely did not accept the message, a retry is allowed.
 * `unknown`: no answer after sending; never retried.
 */
export type PushTicket =
  | { status: 'ok'; ticketId: string }
  | { status: 'failed'; deviceNotRegistered: boolean }
  | { status: 'unknown' };

export interface PushReceipt {
  ticketId: string;
  status: 'ok' | 'device_not_registered' | 'error';
}

export interface PushProvider {
  /** One ticket per message, in the same order. */
  send(messages: readonly PushMessage[]): Promise<PushTicket[]>;
  receipts(ticketIds: readonly string[]): Promise<PushReceipt[]>;
}

export class FakePush implements PushProvider {
  readonly sent: PushMessage[] = [];
  /** Device tokens reported as gone. */
  readonly unregistered = new Set<string>();
  private readonly tickets = new Map<string, string>();
  private counter = 0;

  async send(messages: readonly PushMessage[]): Promise<PushTicket[]> {
    return messages.map((message): PushTicket => {
      if (this.unregistered.has(message.to)) return { status: 'failed', deviceNotRegistered: true };
      this.sent.push(message);
      const ticketId = `ticket_fake_${++this.counter}`;
      this.tickets.set(ticketId, message.to);
      return { status: 'ok', ticketId };
    });
  }

  async receipts(ticketIds: readonly string[]): Promise<PushReceipt[]> {
    return ticketIds.flatMap((ticketId): PushReceipt[] => {
      const to = this.tickets.get(ticketId);
      if (to === undefined) return [];
      return [{ ticketId, status: this.unregistered.has(to) ? 'device_not_registered' : 'ok' }];
    });
  }
}
