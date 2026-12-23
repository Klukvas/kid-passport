import { type TokenPair } from '@kp/shared';
import { z } from 'zod';
import { createApiClient } from '../src/core/api/client';

interface Answer {
  status: number;
  text?: string;
  bytes?: ArrayBuffer;
  type?: string;
}

class FakeXhr {
  static sent: FakeXhr[] = [];
  headers: Record<string, string> = {};
  upload: { onprogress?: (event: object) => void } = {};
  status = 0;
  private type = 'application/pdf';
  responseText = '';
  response: unknown;
  responseType = '';
  withCredentials = true;
  onload = () => {};
  onerror = () => {};
  onabort = () => {};
  onprogress: (event: object) => void = () => {};
  url = '';
  body: unknown;
  constructor(private readonly answer: (xhr: FakeXhr) => Answer | null) {}
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    return name === 'content-type' ? this.type : null;
  }
  abort() {
    this.onabort();
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.sent.push(this);
    const answer = this.answer(this);
    if (!answer) return;
    const event = { lengthComputable: true, loaded: 1, total: 2 };
    this.upload.onprogress?.(event);
    this.onprogress(event);
    this.status = answer.status;
    this.type = answer.type ?? this.type;
    this.responseText = answer.text ?? '';
    this.response = this.responseType === 'arraybuffer' ? answer.bytes : answer.text;
    this.onload();
  }
}

const expired = JSON.stringify({ error: { code: 'ACCESS_TOKEN_EXPIRED', requestId: 'r' } });
const bytes = (text: string) => Uint8Array.from(Buffer.from(text)).buffer;

function setup(answer: (xhr: FakeXhr) => Answer | null) {
  FakeXhr.sent = [];
  let tokens: TokenPair = {
    accessToken: 'access-1',
    accessExpiresAt: '2030-01-01T00:00:00.000Z',
    refreshToken: 'refresh-1',
  };
  return createApiClient({
    baseUrl: '',
    idleTimeoutMs: 20,
    createXhr: () => new FakeXhr(answer) as unknown as XMLHttpRequest,
    fetch: (async () => ({
      status: 200,
      headers: new Headers(),
      text: async () => JSON.stringify({ ...tokens, accessToken: 'access-2' }),
    })) as unknown as typeof fetch,
    session: {
      generation: () => 0,
      tokens: () => tokens,
      saveTokens: async (next) => void (tokens = next),
    },
    onRevoked: async () => {},
    onAccess: async () => {},
  });
}

const schema = z.object({ ok: z.boolean() });

it('uploads with progress and sends again after a refresh', async () => {
  const client = setup((xhr) =>
    xhr.headers.authorization === 'Bearer access-2'
      ? { status: 200, text: '{"ok":true}' }
      : { status: 401, text: expired },
  );
  const shares: number[] = [];
  const body = new Uint8Array([1, 2]);
  await expect(
    client.upload('/files', {
      body,
      contentType: 'image/png',
      schema,
      onProgress: (share) => shares.push(share),
    }),
  ).resolves.toEqual({ ok: true });
  expect(FakeXhr.sent).toHaveLength(2);
  expect(FakeXhr.sent[1]?.body).toBe(body);
  expect(FakeXhr.sent[1]?.headers['content-type']).toBe('image/png');
  expect(shares).toContain(0.5);
});

it('downloads bytes and reads the error of a refused download', async () => {
  const client = setup((xhr) =>
    xhr.url.endsWith('/missing')
      ? { status: 404, bytes: bytes('{"error":{"code":"NOT_FOUND","requestId":"r"}}') }
      : { status: 200, bytes: bytes('PDF') },
  );
  const file = await client.download('/files/1', ['application/pdf']);
  expect(Buffer.from(file.data).toString()).toBe('PDF');
  expect(file.contentType).toBe('application/pdf');
  await expect(client.download('/missing', ['application/pdf'])).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

it('refuses a download that is not of an expected type', async () => {
  const client = setup(() => ({ status: 200, bytes: bytes('<html>'), type: 'text/html' }));
  await expect(client.download('/files/1', ['application/pdf', 'image/*'])).rejects.toMatchObject({
    code: 'BAD_RESPONSE',
  });
  const image = setup(() => ({ status: 200, bytes: bytes('x'), type: 'Image/JPEG; q=1' }));
  await expect(image.download('/files/1', ['image/*'])).resolves.toBeDefined();
});

it('gives up a transfer that stalls, and one that is aborted', async () => {
  const client = setup(() => null);
  await expect(client.download('/files/1', ['application/pdf'])).rejects.toMatchObject({
    code: 'NETWORK',
  });
  const controller = new AbortController();
  const pending = client.download('/files/1', ['application/pdf'], { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: 'NETWORK' });
});
