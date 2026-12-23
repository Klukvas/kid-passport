import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { unlinkSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FamilyCipher } from '../../src/core/crypto/family-crypto.service.js';
import { DecryptionError } from '../../src/core/crypto/field-crypto.js';
import { cipherSizeOf } from '../../src/core/crypto/file-stream.js';
import { FakeStorage } from '../../src/core/storage/fake-storage.js';
import { FsStorage } from '../../src/core/storage/fs-storage.js';
import { readEncrypted } from '../../src/core/storage/read-encrypted.js';
import { S3Storage } from '../../src/core/storage/s3-storage.js';
import { type Storage } from '../../src/core/storage/storage.js';

const stream = (data: Buffer) => Readable.from([data], { objectMode: false });
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'kp-storage-'));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe.each<[string, () => Storage]>([
  ['fs', () => new FsStorage(root)],
  ['fake', () => new FakeStorage()],
])('%s storage', (_, create) => {
  it('stores, sizes, reads and deletes', async () => {
    const storage = create();
    const key = `files/${randomUUID()}`;
    const data = randomBytes(200_000);
    expect(await storage.size(key)).toBeNull();
    await storage.put(key, stream(data));
    expect(await storage.size(key)).toBe(data.length);
    expect((await buffer(await storage.get(key))).equals(data)).toBe(true);
    await storage.delete(key);
    await storage.delete(key);
    expect(await storage.size(key)).toBeNull();
    await expect(storage.get(key)).rejects.toThrow();
  });

  it('refuses keys that leave the root', async () => {
    for (const key of ['../x', '/etc/passwd', 'a/../../b', 'a b']) {
      await expect(create().put(key, stream(Buffer.from('x')))).rejects.toThrow(/storage key/);
    }
  });

  it('rejects an object of the wrong length before the first byte', async () => {
    const storage = create();
    const cipher = new FamilyCipher(randomUUID(), randomBytes(32));
    const file = {
      id: randomUUID(),
      storageKey: randomUUID(),
      salt: randomBytes(32),
      cipherSize: cipherSizeOf(5),
    };
    const hello = stream(Buffer.from('hello'));
    await storage.put(file.storageKey, cipher.encryptFile(file.id, file.salt, hello));
    expect(String(await buffer(await readEncrypted(storage, cipher, file)))).toBe('hello');
    await expect(
      readEncrypted(storage, cipher, { ...file, cipherSize: file.cipherSize + 1 }),
    ).rejects.toThrow(DecryptionError);
  });
});

it('reads from the handle it opened, so a delete cannot break a response', async () => {
  const storage = new FsStorage(root);
  const data = randomBytes(200_000);
  await storage.put('race/object', stream(data));
  const content = await storage.get('race/object');
  // Synchronous, so that it happens before a lazy stream would get to open the path.
  unlinkSync(join(root, 'race/object'));
  expect((await buffer(content)).equals(data)).toBe(true);
});

it('closes the source when the decrypted stream is dropped, also before any read', async () => {
  const source = new PassThrough();
  const storage = {
    size: async () => cipherSizeOf(5),
    get: async () => source,
  } as unknown as Storage;
  const cipher = new FamilyCipher(randomUUID(), randomBytes(32));
  const file = { id: randomUUID(), storageKey: 'x', salt: randomBytes(32) };
  const plain = await readEncrypted(storage, cipher, { ...file, cipherSize: cipherSizeOf(5) });
  plain.destroy();
  await once(plain, 'close');
  expect(source.destroyed).toBe(true);
});

it('closes a stalled source as soon as the reader gives up', async () => {
  // Nothing is ever written: the download from the storage has stopped half-way.
  const source = new PassThrough();
  const storage = {
    size: async () => cipherSizeOf(5),
    get: async () => source,
  } as unknown as Storage;
  const cipher = new FamilyCipher(randomUUID(), randomBytes(32));
  const file = { id: randomUUID(), storageKey: 'x', salt: randomBytes(32) };
  const plain = await readEncrypted(storage, cipher, { ...file, cipherSize: cipherSizeOf(5) });
  plain.on('data', () => undefined);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const closed = once(plain, 'close');
  plain.destroy();
  expect(source.destroyed).toBe(true);
  await closed;
});

describe('s3 storage with a silent server', () => {
  let server: Server;
  let storage: S3Storage;

  beforeAll(async () => {
    server = createServer((request, response) => {
      // "stalls" starts a body and stops; everything else is never answered.
      if (request.url?.includes('stalls')) {
        response.writeHead(200, { 'content-length': '1000' });
        response.write('start');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    storage = new S3Storage({
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      region: 'eu-central-1',
      bucket: 'bucket',
      accessKeyId: 'test',
      secretAccessKey: 'test',
      forcePathStyle: true,
      timeoutMs: 200,
    });
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('gives up on a request that gets no response', async () => {
    await expect(storage.get('silent')).rejects.toThrow(/timeout|timed out/i);
  });

  it('gives up on a body that stops arriving', async () => {
    await expect(buffer(await storage.get('stalls'))).rejects.toThrow(/timeout|timed out|aborted/i);
  });
});

it('leaves no partial object when the source fails', async () => {
  const storage = new FsStorage(root);
  const broken = Readable.from(
    (async function* () {
      yield Buffer.from('part');
      throw new Error('broken');
    })(),
    { objectMode: false },
  );
  await expect(storage.put('partial/object', broken)).rejects.toThrow('broken');
  expect(await readdir(join(root, 'partial'))).toEqual([]);
});
