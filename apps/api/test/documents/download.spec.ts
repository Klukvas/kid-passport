import { Logger } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedactingLogger } from '../../src/core/logging/logger.js';
import { contentDisposition } from '../../src/features/downloads/filename.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { client } from '../health/world.js';
import { storageOf } from '../health/seed.js';
import { documentWorld, jpeg, seedDocument, type DocumentWorld } from './support.js';
import { readFile, writeFile } from 'node:fs/promises';

const lines: string[] = [];
let t: TestApp;
beforeAll(async () => {
  const logger = new RedactingLogger();
  for (const level of ['log', 'warn', 'error'] as const) {
    logger[level] = (message: unknown) => void lines.push(String(message));
  }
  t = await startApp({ logger });
  Logger.overrideLogger(logger);
});
afterAll(() => t.close());

const content = jpeg('download body ');

async function prepared(title = 'Certificate') {
  const w = await documentWorld(t);
  const document = await seedDocument(t, w, w.owner.userId, { content, title });
  return { w, ...document };
}

async function tokenFor(w: DocumentWorld, id: string, who = w.owner): Promise<string> {
  const response = await client(t, who).post(`${w.documents}/${id}/download-token`).expect(200);
  return (response.body as { token: string }).token;
}

const get = (token: string) =>
  request(t.server)
    .get(`/v1/downloads/${token}`)
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    });

describe('download', () => {
  it('gives the file once, with safe headers, and records it', async () => {
    const { w, id } = await prepared('Довідка: "../../etc"\u202e.exe');
    const token = await tokenFor(w, id);
    expect(token).toHaveLength(43);
    const row = await t.prisma.downloadToken.findFirstOrThrow({
      where: { userId: w.owner.userId },
    });
    expect(Buffer.from(row.tokenHash).toString('base64url')).not.toBe(token);
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(120_000);

    await request(t.server).head(`/v1/downloads/${token}`).expect(404);
    const response = await get(token).set('Range', 'bytes=0-3').expect(200);
    expect(response.body).toEqual(content);
    expect(response.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'content-length': String(content.length),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'accept-ranges': 'none',
    });
    const disposition = response.headers['content-disposition']!;
    expect(disposition).toMatch(/^attachment; filename="document\.jpg"; filename\*=UTF-8''/);
    const name = decodeURIComponent(disposition.split("''")[1]!);
    expect(name).not.toMatch(/[/\\"\u202e]/);
    expect(name.endsWith('.jpg')).toBe(true);

    await get(token).expect(404);
    const audit = await t.prisma.auditLog.findMany({
      where: { familyId: w.familyId, action: 'DOCUMENT_DOWNLOADED' },
    });
    expect(audit).toMatchObject([{ targetId: id, actorUserId: w.owner.userId }]);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(token);
  });

  it('serves only one of two simultaneous uses', async () => {
    const { w, id } = await prepared();
    const token = await tokenFor(w, id);
    const statuses = await Promise.all([get(token), get(token)].map(async (r) => (await r).status));
    expect(statuses.sort()).toEqual([200, 404]);
  });

  it.each<[string, (w: DocumentWorld, id: string) => Promise<unknown>]>([
    [
      'the token expired',
      (w) =>
        t.prisma.downloadToken.updateMany({
          where: { userId: w.owner.userId },
          data: { expiresAt: new Date(Date.now() - 1) },
        }),
    ],
    [
      'the session was revoked',
      (w) =>
        t.prisma.session.update({
          where: { id: w.owner.sessionId },
          data: { revokedAt: new Date() },
        }),
    ],
    [
      'the role was lost',
      (w) =>
        t.prisma.membership.update({
          where: { id: w.owner.membershipId },
          data: { role: 'RELATIVE', isOwner: false },
        }),
    ],
    [
      'the membership ended',
      (w) =>
        t.prisma.membership.update({
          where: { id: w.owner.membershipId },
          data: { status: 'REMOVED', isOwner: false, endedAt: new Date() },
        }),
    ],
    [
      'the child is being deleted',
      (w) =>
        t.prisma.child.update({ where: { id: w.childId }, data: { status: 'DELETION_PENDING' } }),
    ],
    ['the document was deleted', (w, id) => client(t, w.second).del(`${w.documents}/${id}`)],
  ])('refuses when %s after the token was issued', async (_, change) => {
    const { w, id } = await prepared();
    const token = await tokenFor(w, id);
    await change(w, id);
    await get(token).expect(404);
  });

  it('issues nothing to another family, another role or a foreign document', async () => {
    const { w, id } = await prepared();
    const other = await documentWorld(t);
    await client(t, other.owner).post(`${w.documents}/${id}/download-token`).expect(404);
    await client(t, other.owner).post(`${other.documents}/${id}/download-token`).expect(404);
    await client(t, w.relative).post(`${w.documents}/${id}/download-token`).expect(403);
    await client(t, w.nanny).post(`${w.documents}/${id}/download-token`).expect(403);
    await get('A'.repeat(43)).expect(404);
  });

  it('sends nothing of a damaged object', async () => {
    const { w, id, storageKey } = await prepared();
    const path = `${t.env.STORAGE_FS_PATH}/${storageKey}`;
    const object = await readFile(path);

    await writeFile(path, object.subarray(0, -1));
    const truncated = await get(await tokenFor(w, id)).expect(500);
    expect(truncated.body.toString()).not.toContain('download body');

    object[3] = object[3]! ^ 1;
    await writeFile(path, object);
    const tampered = await get(await tokenFor(w, id)).then(
      (response) => response.body as Buffer,
      () => Buffer.alloc(0),
    );
    expect(tampered.length).toBeLessThan(content.length);
    await storageOf(t).delete(storageKey);
    await get(await tokenFor(w, id)).expect(500);
  });

  it.each([
    ['', 'document.pdf'],
    ['...', 'document.pdf'],
    ['a/b\\c\r\nSet-Cookie: x', 'a b c Set-Cookie x.pdf'],
    ['.htaccess', 'htaccess.pdf'],
    ['report.exe ', 'report.exe.pdf'],
    ['\ud800', 'document.pdf'],
  ])('builds a harmless name from %j', (title, expected) => {
    const value = contentDisposition(title, 'application/pdf');
    expect(value).not.toMatch(/[\r\n]/);
    expect(decodeURIComponent(value.split("''")[1]!)).toBe(expected);
  });
});
