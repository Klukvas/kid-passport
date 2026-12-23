import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/core/config/env.js';
import {
  DEK_TTL_MS,
  FamilyCipher,
  FamilyCryptoService,
} from '../../src/core/crypto/family-crypto.service.js';
import { DecryptionError } from '../../src/core/crypto/field-crypto.js';
import { CHUNK_SIZE, cipherSizeOf } from '../../src/core/crypto/file-stream.js';
import { PrismaService } from '../../src/core/prisma/prisma.service.js';
import { createTestDatabase } from '../helpers/database.js';
import { masterKey, testVariables } from '../helpers/env.js';
import { createFamily } from '../helpers/factories.js';

const stream = (data: Buffer) => Readable.from([data], { objectMode: false });
const BLOCK = CHUNK_SIZE + 16;

describe('field encryption', () => {
  const family = randomUUID();
  const dek = randomBytes(32);
  const cipher = new FamilyCipher(family, dek);
  const ref = { table: 'allergies', column: 'allergenEnc', rowId: randomUUID() };

  it('round-trips and never repeats a ciphertext', () => {
    const a = cipher.encrypt(ref, 'Арахіс, łzy');
    const b = cipher.encrypt(ref, 'Арахіс, łzy');
    expect(cipher.decrypt(ref, a)).toBe('Арахіс, łzy');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(Buffer.from(a).includes('Арахіс')).toBe(false);
    expect(cipher.encryptOptional(ref, null)).toBeNull();
  });

  it('accepts ids in any letter case', () => {
    const upper = new FamilyCipher(family.toUpperCase(), dek);
    expect(
      upper.decrypt({ ...ref, rowId: ref.rowId.toUpperCase() }, cipher.encrypt(ref, 'x')),
    ).toBe('x');
  });

  it('refuses a value moved to another row, column, table or family', () => {
    const data = cipher.encrypt(ref, 'secret');
    for (const moved of [
      { ...ref, rowId: randomUUID() },
      { ...ref, column: 'reactionEnc' },
      { ...ref, table: 'medications' },
    ]) {
      expect(() => cipher.decrypt(moved, data)).toThrow(DecryptionError);
    }
    // The same key under another family id: only the AAD differs.
    expect(() => new FamilyCipher(randomUUID(), dek).decrypt(ref, data)).toThrow(DecryptionError);
  });

  it('detects a flipped bit anywhere, truncation and appending', () => {
    const data = Buffer.from(cipher.encrypt(ref, 'secret'));
    for (let i = 0; i < data.length; i++) {
      const bad = Buffer.from(data);
      bad[i]! ^= 1;
      expect(() => cipher.decrypt(ref, bad)).toThrow(DecryptionError);
    }
    expect(() => cipher.decrypt(ref, data.subarray(0, -1))).toThrow(DecryptionError);
    expect(() => cipher.decrypt(ref, data.subarray(0, 10))).toThrow(DecryptionError);
    expect(() => cipher.decrypt(ref, Buffer.concat([data, Buffer.from([0])]))).toThrow(
      DecryptionError,
    );
  });
});

describe('file encryption', () => {
  const cipher = new FamilyCipher(randomUUID(), randomBytes(32));
  const fileId = randomUUID();
  const salt = randomBytes(32);
  const encrypt = (plain: Buffer) => buffer(cipher.encryptFile(fileId, salt, stream(plain)));
  const decrypt = (data: Buffer, from = cipher, id = fileId, s: Buffer = salt) =>
    buffer(from.decryptFile(id, s, stream(data)));

  it.each([0, 1, CHUNK_SIZE - 1, CHUNK_SIZE, CHUNK_SIZE + 1, CHUNK_SIZE * 3, CHUNK_SIZE * 3 + 7])(
    'round-trips %i bytes with the predicted size',
    async (size) => {
      const plain = randomBytes(size);
      const data = await encrypt(plain);
      expect(data.length).toBe(cipherSizeOf(size));
      expect((await decrypt(data)).equals(plain)).toBe(true);
    },
  );

  it('handles input arriving in small pieces', async () => {
    const plain = randomBytes(CHUNK_SIZE + 100);
    const pieces = Array.from({ length: Math.ceil(plain.length / 1000) }, (_, i) =>
      plain.subarray(i * 1000, (i + 1) * 1000),
    );
    const data = await buffer(cipher.encryptFile(fileId, salt, Readable.from(pieces)));
    expect((await decrypt(data)).equals(plain)).toBe(true);
  });

  it('rejects corruption', async () => {
    const data = await encrypt(randomBytes(CHUNK_SIZE * 3 + 7));
    const flipped = Buffer.from(data);
    flipped[BLOCK + 5]! ^= 1;
    const vectors: Record<string, Buffer> = {
      'bit flip': flipped,
      'cut at a chunk boundary': data.subarray(0, 2 * BLOCK),
      'cut inside a chunk': data.subarray(0, 2 * BLOCK + 100),
      'cut inside a tag': data.subarray(0, -1),
      empty: Buffer.alloc(0),
      'reordered chunks': Buffer.concat([
        data.subarray(BLOCK, 2 * BLOCK),
        data.subarray(0, BLOCK),
        data.subarray(2 * BLOCK),
      ]),
      'appended byte': Buffer.concat([data, Buffer.from('x')]),
      'appended chunk': Buffer.concat([data, data.subarray(0, BLOCK)]),
    };
    for (const [name, bad] of Object.entries(vectors)) {
      await expect(decrypt(bad), name).rejects.toThrow(DecryptionError);
    }
  });

  it('is bound to the family, the file and the salt', async () => {
    const data = await encrypt(randomBytes(10));
    await expect(decrypt(data, new FamilyCipher(randomUUID(), randomBytes(32)))).rejects.toThrow();
    await expect(decrypt(data, cipher, randomUUID())).rejects.toThrow(DecryptionError);
    await expect(decrypt(data, cipher, fileId, randomBytes(32))).rejects.toThrow(DecryptionError);
  });

  it('delivers only authenticated chunks before failing', async () => {
    const plain = randomBytes(CHUNK_SIZE * 2);
    const data = await encrypt(plain);
    data[data.length - 1]! ^= 1;
    const received: Buffer[] = [];
    await expect(async () => {
      for await (const chunk of cipher.decryptFile(fileId, salt, stream(data)))
        received.push(chunk);
    }).rejects.toThrow(DecryptionError);
    expect(Buffer.concat(received).equals(plain.subarray(0, CHUNK_SIZE))).toBe(true);
  });
});

describe('family keys', () => {
  const k1 = masterKey();
  const k2 = masterKey();
  let url: string;
  const opened: PrismaService[] = [];

  function service(keys: string, active: string) {
    const env = loadEnv(testVariables(url, { MASTER_KEYS: keys, MASTER_KEY_ACTIVE: active }));
    const prisma = new PrismaService(env);
    opened.push(prisma);
    return { prisma, crypto: new FamilyCryptoService(prisma, env) };
  }

  beforeAll(async () => {
    url = await createTestDatabase();
  });
  afterAll(async () => {
    await Promise.all(opened.map((p) => p.$disconnect()));
  });

  it('rotates the master key without touching data, and checks keys at start', async () => {
    const before = service(`k1:${k1}`, 'k1');
    const familyId = await createFamily(before.prisma);
    const cipher = await before.crypto.createKey(familyId);
    const ref = { table: 'families', column: 'nameEnc', rowId: familyId };
    const data = cipher.encrypt(ref, 'name');
    await before.crypto.checkMasterKeys();

    const during = service(`k1:${k1},k2:${k2}`, 'k2');
    expect(await during.crypto.rewrap()).toBe(1);
    expect(await during.crypto.rewrap()).toBe(0);

    const after = service(`k2:${k2}`, 'k2');
    await after.crypto.checkMasterKeys();
    expect((await after.crypto.forFamily(familyId)).decrypt(ref, data)).toBe('name');

    // The old key is gone from the environment, or the id now holds different bytes.
    await expect(before.crypto.checkMasterKeys()).rejects.toThrow(/not configured/);
    await expect(service(`k2:${masterKey()}`, 'k2').crypto.checkMasterKeys()).rejects.toThrow(
      /does not unwrap/,
    );
  });

  it('forgets the data key when the family is shredded', async () => {
    const { prisma, crypto } = service(`k2:${k2}`, 'k2');
    const familyId = await createFamily(prisma);
    await crypto.createKey(familyId);
    await crypto.forFamily(familyId);
    await crypto.destroyKey(familyId);
    await expect(crypto.forFamily(familyId)).rejects.toThrow();
  });

  it('does not accept a wrapped key moved between families', async () => {
    const { prisma, crypto } = service(`k2:${k2}`, 'k2');
    const [a, b] = [await createFamily(prisma), await createFamily(prisma)];
    await crypto.createKey(a);
    const row = await prisma.familyKey.findUniqueOrThrow({ where: { familyId: a } });
    await prisma.familyKey.create({
      data: { familyId: b, masterKeyId: row.masterKeyId, wrappedDek: row.wrappedDek },
    });
    await expect(crypto.forFamily(b)).rejects.toThrow(DecryptionError);
  });
});

describe('data key cache', () => {
  let prisma: PrismaService;
  let crypto: FamilyCryptoService;

  beforeAll(async () => {
    const env = loadEnv(testVariables(await createTestDatabase()));
    prisma = new PrismaService(env);
    crypto = new FamilyCryptoService(prisma, env);
  });
  afterAll(() => prisma.$disconnect());

  it('keeps no key that was read inside a transaction that rolled back', async () => {
    const family = await createFamily(prisma);
    await expect(
      prisma.$transaction(async (tx) => {
        await crypto.createKey(family, tx);
        await crypto.forFamily(family, tx);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await expect(crypto.forFamily(family)).rejects.toThrow();
  });

  it('keeps no key that was destroyed while it was being read', async () => {
    const family = await createFamily(prisma);
    await crypto.createKey(family);
    const find = prisma.familyKey.findUniqueOrThrow.bind(prisma.familyKey);
    const spy = vi.spyOn(prisma.familyKey, 'findUniqueOrThrow').mockImplementationOnce((async (
      args: Parameters<typeof find>[0],
    ) => {
      const row = await find(args);
      await crypto.destroyKey(family);
      return row;
    }) as never);
    await crypto.forFamily(family);
    spy.mockRestore();
    await expect(crypto.forFamily(family)).rejects.toThrow();
  });

  it('drops expired keys without waiting for another request for them', async () => {
    const family = await createFamily(prisma);
    await crypto.createKey(family);
    await crypto.forFamily(family);
    crypto.sweep();
    expect(crypto.cachedKeys).toBe(1);
    crypto.sweep(Date.now() + DEK_TTL_MS);
    expect(crypto.cachedKeys).toBe(0);
  });
});
