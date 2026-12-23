import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { createFamily } from '../helpers/factories.js';

const role = `kp_app_${randomBytes(4).toString('hex')}`;
const password = randomBytes(16).toString('hex');
let t: TestApp;
let owner: Client;
let app: Client;

beforeAll(async () => {
  t = await startApp();
  owner = new Client({ connectionString: t.env.DATABASE_URL });
  await owner.connect();
  await owner.query(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);
  const script = await readFile(
    new URL('../../prisma/production-role.sql', import.meta.url),
    'utf8',
  );
  // psql substitutes :"app_role"; here the test does.
  await owner.query(script.replaceAll(':"app_role"', `"${role}"`));
  const url = new URL(t.env.DATABASE_URL);
  url.username = role;
  url.password = password;
  app = new Client({ connectionString: url.href });
  await app.connect();
});

afterAll(async () => {
  await app.end();
  await owner.query(`DROP OWNED BY "${role}"`);
  await owner.query(`DROP ROLE "${role}"`);
  await owner.end();
  await t.close();
});

const count = (familyId: string) => t.prisma.auditLog.count({ where: { familyId } });
async function familyWithEntry() {
  const familyId = await createFamily(t.prisma);
  await t.app.get(AuditService).record({ familyId, action: 'MEMBER_INVITED' });
  return familyId;
}

describe('audit log against the production database role', () => {
  it('lets the application write and read, but not change, delete or disarm', async () => {
    const family = await familyWithEntry();
    await app.query(`SET kp.audit_purge = 'on'`);
    await app.query(`INSERT INTO audit_log ("familyId", action) VALUES ($1, 'MEMBER_INVITED')`, [
      family,
    ]);
    for (const statement of [
      `UPDATE audit_log SET target = 'x'`,
      'DELETE FROM audit_log',
      'TRUNCATE audit_log',
    ]) {
      await expect(app.query(statement)).rejects.toThrow(/permission denied/);
    }
    for (const statement of [
      'ALTER TABLE audit_log DISABLE TRIGGER ALL',
      'DROP TRIGGER audit_log_no_change ON audit_log',
      'DROP TABLE audit_log',
    ]) {
      await expect(app.query(statement)).rejects.toThrow(/must be owner/);
    }
    expect(await count(family)).toBe(2);
  });

  it('cannot fake a purge with temporary tables that shadow the real ones', async () => {
    const family = await familyWithEntry();
    await app.query('CREATE TEMP TABLE families (id uuid, status text)');
    await app.query(`INSERT INTO families VALUES ($1, 'PURGING')`, [family]);
    await app.query('CREATE TEMP TABLE audit_log ("familyId" uuid, "createdAt" timestamptz)');
    await expect(app.query('SELECT public.audit_purge_family($1)', [family])).rejects.toThrow(
      /not being purged/,
    );
    await app.query('DROP TABLE pg_temp.families, pg_temp.audit_log');
    expect(await count(family)).toBe(1);
  });

  it('purges through the two functions only', async () => {
    const family = await familyWithEntry();
    await app.query('SELECT audit_purge_expired()');
    await app.query(`UPDATE families SET status = 'PURGING' WHERE id = $1`, [family]);
    await app.query('SELECT audit_purge_family($1)', [family]);
    expect(await count(family)).toBe(0);
  });
});
