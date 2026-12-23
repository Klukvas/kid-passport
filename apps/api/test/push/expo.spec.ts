import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpoPush } from '../../src/core/providers/expo-push.js';
import { PUSH, type FakePush } from '../../src/core/providers/push.js';
import { PushReceipts } from '../../src/features/push/push-receipts.js';
import { formatTickets } from '../../src/features/push/tickets.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { createFamily, createSession, createUser } from '../helpers/factories.js';

interface Call {
  path: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}
let calls: Call[] = [];
let answer: (call: Call, response: ServerResponse) => void;
let baseUrl: string;

const server = createServer((request, response) => {
  const parts: Buffer[] = [];
  request.on('data', (part: Buffer) => parts.push(part));
  request.on('end', () => {
    const call = {
      path: request.url!,
      headers: request.headers,
      body: JSON.parse(Buffer.concat(parts).toString()),
    };
    calls.push(call);
    answer(call, response);
  });
});
const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};
const message = (to: string) => ({ to, title: 'Title', body: 'Body', data: { type: 'reminder' } });
const tickets: typeof answer = (call, response) =>
  json(response, 200, {
    data: (call.body as unknown[]).map((_, i) => ({ status: 'ok', id: `t${i}` })),
  });

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  calls = [];
  answer = tickets;
});

describe('Expo adapter', () => {
  it('sends in chunks of 100 with the access token and keeps the order', async () => {
    const push = new ExpoPush({ baseUrl, accessToken: 'token-for-test' });
    const result = await push.send(Array.from({ length: 250 }, (_, i) => message(`to-${i}`)));
    expect(calls.map((c) => (c.body as unknown[]).length)).toEqual([100, 100, 50]);
    expect(calls[0]!.path).toBe('/--/api/v2/push/send');
    expect(calls[0]!.headers.authorization).toBe('Bearer token-for-test');
    expect(result).toHaveLength(250);
    expect(result[101]).toEqual({ status: 'ok', ticketId: 't1' });
  });

  it('tells a refused ticket and an unregistered device apart', async () => {
    answer = (_, response) =>
      json(response, 200, {
        data: [
          { status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } },
          { status: 'error', message: 'x' },
        ],
      });
    expect(await new ExpoPush({ baseUrl }).send([message('a'), message('b')])).toEqual([
      { status: 'failed', deviceNotRegistered: true },
      { status: 'failed', deviceNotRegistered: false },
    ]);
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it.each([400, 429, 500, 503])('reports status %i as a refusal', async (status) => {
    answer = (_, response) => json(response, status, { errors: [] });
    expect(await new ExpoPush({ baseUrl }).send([message('a')])).toEqual([
      { status: 'failed', deviceNotRegistered: false },
    ]);
  });

  it('reports a refused connection as failed', async () => {
    // A port that was just freed: nothing listens there.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));
    expect(
      await new ExpoPush({ baseUrl: `http://127.0.0.1:${port}` }).send([message('a')]),
    ).toEqual([{ status: 'failed', deviceNotRegistered: false }]);
  });

  it.each(['UND_ERR_CONNECT_TIMEOUT', 'ETIMEDOUT'])(
    'reports a connection that never opened (%s) as failed',
    async (code) => {
      const cause = Object.assign(new Error('connect'), { code });
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed', { cause }));
      expect(await new ExpoPush({ baseUrl }).send([message('a')])).toEqual([
        { status: 'failed', deviceNotRegistered: false },
      ]);
    },
  );

  it.each<[string, typeof answer]>([
    ['no answer in time', () => undefined],
    ['a dropped connection', (_, response) => response.destroy()],
    ['an unreadable body', (_, response) => response.end('<html>')],
    ['too few tickets', (_, response) => json(response, 200, { data: [] })],
  ])('reports %s as unknown', async (_, behaviour) => {
    answer = behaviour;
    const push = new ExpoPush({ baseUrl, timeoutMs: 200 });
    expect(await push.send([message('a')])).toEqual([{ status: 'unknown' }]);
  });

  it('reads receipts in chunks and throws when the service does not answer', async () => {
    answer = (call, response) =>
      json(response, 200, {
        data: {
          [(call.body as { ids: string[] }).ids[0]!]: {
            status: 'error',
            details: { error: 'DeviceNotRegistered' },
          },
        },
      });
    const push = new ExpoPush({ baseUrl });
    const ids = Array.from({ length: 301 }, (_, i) => `id-${i}`);
    expect(await push.receipts(ids)).toEqual([
      { ticketId: 'id-0', status: 'device_not_registered' },
      { ticketId: 'id-300', status: 'device_not_registered' },
    ]);
    answer = (_, response) => json(response, 200, { data: { a: null } });
    expect(await push.receipts(['a'])).toEqual([{ ticketId: 'a', status: 'error' }]);
    answer = (_, response) => json(response, 500, {});
    await expect(push.receipts(['a'])).rejects.toThrow();
  });
});

describe('receipts job', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp();
  });
  afterAll(() => t.close());

  it('removes the token a receipt names, but not one registered since', async () => {
    const push = t.app.get<FakePush>(PUSH);
    const familyId = await createFamily(t.prisma);
    const userId = await createUser(t.prisma);
    const devices = [];
    for (const token of ['gone', 'replaced', 'fine']) {
      const session = await createSession(t.prisma, userId);
      const id = randomUUID();
      await t.prisma.device.create({
        data: { id, userId, sessionId: session.id, platform: 'ios', expoPushToken: token },
      });
      devices.push({ deviceId: id, token });
    }
    const sent = await push.send(devices.map((d) => message(d.token)));
    const delivery = randomUUID();
    await t.prisma.reminderDelivery.create({
      data: {
        id: delivery,
        familyId,
        userId,
        kind: 'VISIT',
        occurrence: 'visit:x',
        scheduledFor: new Date(),
        status: 'SENT',
        ticketId: formatTickets(
          devices.map((d, i) => ({
            ...d,
            ticketId: (sent[i] as { ticketId: string }).ticketId,
          })),
        ),
      },
    });
    await t.prisma.device.update({
      where: { id: devices[1]!.deviceId },
      data: { expoPushToken: 'new-token' },
    });
    push.unregistered.add('gone').add('replaced');
    const receipts = t.app.get(PushReceipts);
    await receipts.run();
    // Too early: nothing is asked yet.
    expect(await t.prisma.device.count({ where: { expoPushToken: { not: null } } })).toBe(3);
    await receipts.run(new Date(Date.now() + 16 * 60_000));
    const tokens = (await t.prisma.device.findMany()).map((d) => d.expoPushToken).sort();
    expect(tokens).toEqual(['fine', 'new-token', null]);
    const row = await t.prisma.reminderDelivery.findUniqueOrThrow({ where: { id: delivery } });
    expect(row.ticketId).toBeNull();
  });
});
