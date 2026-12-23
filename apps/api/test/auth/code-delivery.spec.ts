import { request as httpRequest } from 'node:http';
import { type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LoginCodeService } from '../../src/features/auth/login-code.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { newEmail, sentCode } from '../helpers/auth.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
  await t.app.listen(0, '127.0.0.1');
});
afterAll(() => t.close());

describe('delivery of the code', () => {
  it('sends the letter when the client left before the answer was ready', async () => {
    const service = t.app.get(LoginCodeService);
    const real = service.request.bind(service);
    let gone = () => {};
    const left = new Promise<void>((resolve) => (gone = resolve));
    vi.spyOn(service, 'request').mockImplementationOnce(async (...args) => {
      await left;
      return real(...args);
    });

    const email = newEmail();
    const { port } = t.server.address() as AddressInfo;
    const client = httpRequest({
      host: '127.0.0.1',
      port,
      path: '/v1/auth/code',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    client.on('error', () => {});
    t.server.once('request', (_: unknown, response: NodeJS.EventEmitter) => {
      response.once('close', gone);
      setImmediate(() => client.destroy());
    });
    client.end(JSON.stringify({ email, locale: 'uk' }));

    await expect(sentCode(t, email)).resolves.toMatch(/^\d{6}$/);
  });
});
