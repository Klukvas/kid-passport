import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { createFamily } from '../helpers/factories.js';

let t: TestApp;
let audit: AuditService;

beforeAll(async () => {
  t = await startApp();
  audit = t.app.get(AuditService);
});
afterAll(() => t.close());

const count = (familyId: string) => t.prisma.auditLog.count({ where: { familyId } });
const entry = (familyId: string) => ({ familyId, action: 'MEMBER_INVITED' as const });

describe('audit log', () => {
  it('cannot be updated, deleted or truncated', async () => {
    const family = await createFamily(t.prisma);
    await audit.record(entry(family));
    const where = { familyId: family };
    await expect(t.prisma.auditLog.updateMany({ where, data: { target: 'x' } })).rejects.toThrow(
      /append-only/,
    );
    await expect(t.prisma.auditLog.deleteMany({ where })).rejects.toThrow(/append-only/);
    await expect(t.prisma.$executeRaw`TRUNCATE audit_log`).rejects.toThrow(/append-only/);
    expect(await count(family)).toBe(1);
  });

  it('is purged by age only after a year', async () => {
    const family = await createFamily(t.prisma);
    const age = (days: number) => new Date(Date.now() - days * 86_400_000);
    await t.prisma.auditLog.create({ data: { ...entry(family), createdAt: age(400) } });
    await t.prisma.auditLog.create({ data: { ...entry(family), createdAt: age(360) } });
    await audit.purgeExpired();
    expect(await count(family)).toBe(1);
    // The permission to delete does not outlive the function call.
    await expect(t.prisma.auditLog.deleteMany({ where: { familyId: family } })).rejects.toThrow();
  });

  it('is purged for a family only while it is PURGING', async () => {
    const [family, kept] = [await createFamily(t.prisma), await createFamily(t.prisma)];
    await audit.record(entry(family));
    await audit.record(entry(kept));
    await expect(audit.purgeFamily(family)).rejects.toThrow(/not being purged/);
    await t.prisma.family.update({ where: { id: family }, data: { status: 'PURGING' } });
    await audit.purgeFamily(family);
    expect([await count(family), await count(kept)]).toEqual([0, 1]);
  });

  it('commits or rolls back together with the action', async () => {
    const family = await createFamily(t.prisma);
    await expect(
      t.prisma.$transaction(async (tx) => {
        await audit.record(entry(family), tx);
        throw new Error('action failed');
      }),
    ).rejects.toThrow('action failed');
    expect(await count(family)).toBe(0);
  });

  it('collapses repeated views, also concurrent ones, per person and section', async () => {
    const family = await createFamily(t.prisma);
    const view = (actorUserId: string, target: string) =>
      audit.recordView({ familyId: family, actorUserId, target });
    const actor = randomUUID();
    await Promise.all(Array.from({ length: 6 }, () => view(actor, 'allergies')));
    await view(actor, 'visits');
    await view(randomUUID(), 'allergies');
    expect(await count(family)).toBe(3);
  });

  it('refuses free text in metadata', async () => {
    const family = await createFamily(t.prisma);
    for (const value of ['Peanut allergy', 'a@b.pl']) {
      await expect(audit.record({ ...entry(family), metadata: { value } })).rejects.toThrow(/ids/);
    }
    await audit.record({ ...entry(family), metadata: { role: 'NANNY', id: randomUUID() } });
  });
});
