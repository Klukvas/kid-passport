import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buffer } from 'node:stream/consumers';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { readEncrypted } from '../../src/core/storage/read-encrypted.js';
import { STORAGE, type Storage } from '../../src/core/storage/storage.js';
import { seedSynthetic } from '../../src/scripts/synthetic-data.js';
import { startApp, type TestApp } from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const deps = () => ({
  env: t.env,
  prisma: t.prisma,
  crypto: t.app.get(FamilyCryptoService),
  storage: t.app.get<Storage>(STORAGE),
});

describe('synthetic data', () => {
  it('is refused in production', async () => {
    const env = { ...t.env, NODE_ENV: 'production' as const };
    await expect(seedSynthetic({ ...deps(), env })).rejects.toThrow(/production/);
    expect(await t.prisma.user.count()).toBe(0);
  });

  it('creates the families once, readable with the family keys', async () => {
    expect(await seedSynthetic(deps())).toEqual({ families: 3 });
    expect(await seedSynthetic(deps())).toEqual({ families: 0 });
    const roles = await t.prisma.membership.groupBy({ by: ['role'], _count: true });
    expect(roles.map((r) => r.role).sort()).toEqual(['NANNY', 'PARENT', 'RELATIVE']);
    expect(await t.prisma.membership.count({ where: { expiresAt: { lt: new Date() } } })).toBe(1);

    const names = await Promise.all(
      (await t.prisma.child.findMany()).map(async (child) => {
        const cipher = await deps().crypto.forFamily(child.familyId);
        const ref = { table: 'children', column: 'firstNameEnc', rowId: child.id };
        return cipher.decrypt(ref, child.firstNameEnc);
      }),
    );
    expect(Math.max(...names.map((n) => n.length))).toBeGreaterThanOrEqual(25);

    const file = await t.prisma.storedFile.findFirstOrThrow();
    const cipher = await deps().crypto.forFamily(file.familyId);
    const plain = await buffer(await readEncrypted(deps().storage, cipher, file));
    expect(plain.toString()).toContain('%PDF');
  });
});
