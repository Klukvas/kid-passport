import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/core/config/env.js';
import { FakeCreem } from '../../src/core/providers/creem.js';
import { FakeParser } from '../../src/core/providers/parser.js';
import { FakePush } from '../../src/core/providers/push.js';
import { FakeRevenueCat } from '../../src/core/providers/revenuecat.js';
import { disabled } from '../../src/core/providers/select.js';
import { duplicated, reordered } from '../../src/core/providers/webhook.js';
import { startApp } from '../helpers/app.js';
import { testVariables } from '../helpers/env.js';
import { CREEM, type CreemProvider } from '../../src/core/providers/creem.js';
import { REVENUECAT, type RevenueCatProvider } from '../../src/core/providers/revenuecat.js';

const at = new Date('2026-01-01T00:00:00Z');

describe('fake webhooks', () => {
  it('signs Creem events, including repeats, reordering and unknown types', () => {
    const creem = new FakeCreem();
    const subscription = creem.subscription();
    const deliveries = [
      creem.sign(creem.event('subscription.paid', subscription)),
      creem.sign(creem.event('subscription.something_new', subscription)),
    ];
    for (const { body, headers } of [...reordered(deliveries), ...duplicated(deliveries[0]!)]) {
      expect(creem.verifyWebhook(Buffer.from(body), headers)).toBe(true);
      expect(creem.verifyWebhook(Buffer.from(`${body} `), headers)).toBe(false);
      expect(creem.verifyWebhook(Buffer.from(body), {})).toBe(false);
    }
    expect(reordered(deliveries)[0]!.body).toContain('subscription.something_new');
    const again = new FakeCreem();
    expect(again.sign(again.event('subscription.paid', again.subscription()))).toEqual(
      deliveries[0],
    );
  });

  it('signs RevenueCat events and enforces the header, the HMAC and its age', () => {
    const rc = new FakeRevenueCat();
    const { body, headers } = rc.sign(rc.event('SOMETHING_NEW', 'user-1'), at);
    const verify = (h: Record<string, string>, now = at, payload = body) =>
      rc.verifyWebhook(Buffer.from(payload), h, now);
    expect(verify(headers)).toBe(true);
    expect(verify(headers, new Date(at.getTime() + 301_000))).toBe(false);
    expect(verify(headers, at, `${body} `)).toBe(false);
    expect(verify({ ...headers, authorization: 'Bearer other' })).toBe(false);
    expect(verify({ authorization: headers.authorization! })).toBe(false);
    expect(JSON.parse(body)).toMatchObject({
      api_version: '1.0',
      event: { type: 'SOMETHING_NEW' },
    });
  });

  it('keeps push and parsing deterministic', async () => {
    const push = new FakePush();
    push.unregistered.add('gone');
    const message = { title: 't', body: 'b' };
    expect(
      await push.send([
        { to: 'a', ...message },
        { to: 'gone', ...message },
      ]),
    ).toEqual([
      { status: 'ok', ticketId: 'ticket_fake_1' },
      { status: 'failed', deviceNotRegistered: true },
    ]);
    const parse = () => new FakeParser().parse({ content: Buffer.from('x'), mimeType: 'a' });
    expect(await parse()).toEqual(await parse());
  });
});

describe('switched-off providers', () => {
  it('fail every call and refuse every webhook', async () => {
    await expect(disabled<{ send(): Promise<void> }>(['send']).send()).rejects.toThrow(
      'PROVIDER_UNAVAILABLE',
    );
    const t = await startApp({
      variables: { CREEM_PROVIDER: 'disabled', REVENUECAT_PROVIDER: 'disabled' },
    });
    const creem = t.app.get<CreemProvider>(CREEM);
    const rc = t.app.get<RevenueCatProvider>(REVENUECAT);
    expect(creem.verifyWebhook(Buffer.from('{}'), {})).toBe(false);
    expect(rc.verifyWebhook(Buffer.from('{}'), {}, at)).toBe(false);
    await t.close();
  });

  it('refuses at start a document reader outside the EU', async () => {
    const outside = {
      PARSER_PROVIDER: 'bedrock',
      AWS_REGION: 'eu-west-2',
      BEDROCK_MODEL_ID: 'eu.model',
    };
    // The environment check passes these: London is "eu-" in name.
    expect(() =>
      loadEnv(testVariables('postgresql://unused@127.0.0.1:1/x', outside)),
    ).not.toThrow();
    await expect(startApp({ variables: outside })).rejects.toThrow('AWS_REGION');
  });
});
