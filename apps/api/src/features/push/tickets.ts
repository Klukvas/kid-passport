import { createHash } from 'node:crypto';

/**
 * A delivery has one ticket column and a person may have several devices. The token is kept as a
 * short hash, so that a late receipt cannot remove a token registered since.
 */
export interface SentTicket {
  deviceId: string;
  tokenHash: string;
  ticketId: string;
}

export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex').slice(0, 16);

export const formatTickets = (sent: { deviceId: string; token: string; ticketId: string }[]) =>
  JSON.stringify(
    sent.map(({ deviceId, token, ticketId }) => [deviceId, tokenHash(token), ticketId]),
  );

export const parseTickets = (value: string): SentTicket[] =>
  (JSON.parse(value) as [string, string, string][]).map(([deviceId, hash, ticketId]) => ({
    deviceId,
    tokenHash: hash,
    ticketId,
  }));
