import { type LoggerService } from '@nestjs/common';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { describeError, redact, redactPath } from '../../src/core/logging/redact.js';
import { RedactingLogger } from '../../src/core/logging/logger.js';
import { scrubEvent } from '../../src/core/monitoring/monitoring.js';
import { startApp, type TestApp } from '../helpers/app.js';

const token = 'Zm9vYmFyMTIzNDU2Nzg5MFFXRQ';

describe('redaction', () => {
  it('removes tokens from paths', () => {
    for (const prefix of ['/e/', '/downloads/', '/v1/downloads/', '/i/', '/object/']) {
      expect(redactPath(`${prefix}${token}?lang=uk`)).toBe(`${prefix}[redacted]`);
      expect(redact(`GET ${prefix}abc done`)).toBe(`GET ${prefix}[redacted] done`);
    }
    expect(redactPath('/v1/families?q=secret')).toBe('/v1/families');
  });

  it('removes credentials and addresses from text, and keeps ids', () => {
    const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const out = redact(`Bearer abc.def of person@test.example ${token} user ${id}`);
    expect(out).toBe(`Bearer [redacted] of [email] [redacted] user ${id}`);
    expect(redact('__Host-kp_session=abc; a=1')).toBe('__Host-kp_session=[redacted]; a=1');
  });

  it('drops error messages', () => {
    const out = describeError(new Error('duplicate key (email)=(person@test.example)'));
    expect(out).toMatch(/^Error\n\s+at /);
    expect(out).not.toContain('duplicate');
  });

  it('keeps only type, positions and tags in monitoring events', () => {
    const event = scrubEvent({
      type: undefined,
      user: { email: 'person@test.example' },
      request: { url: `https://x/e/${token}` },
      breadcrumbs: [{ message: 'Софія' }],
      extra: { body: 'Софія' },
      message: `opened /e/${token}`,
      exception: {
        values: [
          { type: 'TypeError', value: 'Софія', stacktrace: { frames: [{ vars: { a: 'Софія' } }] } },
        ],
      },
    });
    const text = JSON.stringify(event);
    expect(text).not.toMatch(/Софія|person@|Zm9v/);
    expect(event.exception?.values?.[0]?.type).toBe('TypeError');
  });
});

describe('request log', () => {
  const lines: string[] = [];
  let t: TestApp;
  afterAll(() => t.close());

  it('never contains a token from the URL', async () => {
    const logger: LoggerService = new RedactingLogger();
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string) => (lines.push(String(chunk)), true)) as typeof write;
    try {
      t = await startApp({ logger });
      await request(t.server).get(`/e/${token}`);
      await request(t.server).get(`/v1/downloads/${token}?x=${token}`);
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.stdout.write = write;
    }
    const log = lines.join('');
    expect(log).toContain('[redacted]');
    expect(log).not.toContain(token);
  });
});
