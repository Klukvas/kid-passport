import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { type ConsentKind } from '@kp/shared';
import request from 'supertest';
import { cipherSizeOf } from '../../src/core/crypto/file-stream.js';
import { type TestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { later } from '../helpers/factories.js';
import { type Person } from '../helpers/family.js';
import { familyWorld, type FamilyWorld } from '../health/world.js';
import { cipherOf, storageOf } from '../health/seed.js';

const body = (head: number[] | string, marker: string) =>
  Buffer.concat([Buffer.from(head as string), Buffer.from(marker.repeat(20))]);

export const jpeg = (marker = 'synthetic jpeg ') => body([0xff, 0xd8, 0xff, 0xe0], marker);
export const pdf = (pages = 1, marker = 'synthetic pdf ') =>
  Buffer.from(`%PDF-1.7\n${'<< /Type /Page >>\n'.repeat(pages)}${marker.repeat(10)}\n%%EOF`);

export async function grant(t: TestApp, familyId: string, userId: string, kind: ConsentKind) {
  await t.prisma.consent.create({
    data: {
      id: randomUUID(),
      familyId,
      userId,
      kind,
      textVersion: 'draft-1',
      locale: 'uk',
    },
  });
}

/** Both parents have every consent. */
export async function documentWorld(t: TestApp, options: { paid?: boolean } = {}) {
  const world = await familyWorld(t, options);
  for (const { userId } of [world.owner, world.second]) {
    await grant(t, world.familyId, userId, 'DOCUMENTS');
    await grant(t, world.familyId, userId, 'DOCUMENT_PARSING');
  }
  return { ...world, documents: `${world.child}/documents` };
}
export type DocumentWorld = FamilyWorld & { documents: string };

export interface UploadOptions {
  content?: Buffer;
  title?: string;
  category?: string;
  documentOn?: string;
  fileName?: string;
}

export function upload(t: TestApp, w: DocumentWorld, who: Person, options: UploadOptions = {}) {
  const { content = jpeg(), title = 'Certificate', category = 'OTHER' } = options;
  let call = request(t.server)
    .post(w.documents)
    .set(bearer(who.token))
    .field('title', title)
    .field('category', category);
  if (options.documentOn !== undefined) call = call.field('documentOn', options.documentOn);
  return call.attach('file', content, {
    filename: options.fileName ?? 'scan.jpg',
    contentType: 'image/jpeg',
  });
}

/** A stored document, made without the API. */
export async function seedDocument(
  t: TestApp,
  { familyId, childId }: { familyId: string; childId: string },
  by: string,
  { content = jpeg(), title = 'Certificate', mimeType = 'image/jpeg', createdAt = new Date() } = {},
) {
  const id = randomUUID();
  const fileId = randomUUID();
  const salt = new Uint8Array(randomBytes(32));
  const storageKey = randomUUID();
  const cipher = await cipherOf(t, familyId);
  await storageOf(t).put(storageKey, cipher.encryptFile(fileId, salt, Readable.from([content])));
  await t.prisma.storedFile.create({
    data: {
      id: fileId,
      familyId,
      purpose: 'DOCUMENT',
      status: 'READY',
      storageKey,
      mimeType,
      plainSize: content.length,
      cipherSize: cipherSizeOf(content.length),
      salt,
      createdAt,
    },
  });
  await t.prisma.document.create({
    data: {
      id,
      familyId,
      childId,
      fileId,
      category: 'OTHER',
      consentUserId: by,
      createdAt,
      titleEnc: cipher.encrypt({ table: 'documents', column: 'titleEnc', rowId: id }, title),
    },
  });
  await t.prisma.family.update({
    where: { id: familyId },
    data: { storageBytes: { increment: content.length } },
  });
  return { id, fileId, storageKey };
}

export async function payFamily(t: TestApp, familyId: string) {
  await t.prisma.familyEntitlement.create({
    data: { familyId, planKey: 'family', accessUntil: later() },
  });
}

/** Objects of the file storage of the application, read from disk. */
export async function storedObjects(t: TestApp): Promise<Buffer[]> {
  const { readdir, readFile } = await import('node:fs/promises');
  const root = t.env.STORAGE_FS_PATH!;
  const names = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  return Promise.all(
    names
      .filter((entry) => entry.isFile())
      .map((entry) => readFile(`${entry.parentPath}/${entry.name}`)),
  );
}

export const storageBytes = async (t: TestApp, familyId: string) =>
  Number((await t.prisma.family.findUniqueOrThrow({ where: { id: familyId } })).storageBytes);
