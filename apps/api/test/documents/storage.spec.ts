import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { type AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ChildPurger } from '../../src/core/registries/registries.js';
import { FileCleanup, STALE_UPLOAD_MS } from '../../src/features/children/file-cleanup.js';
import { DocumentData } from '../../src/features/documents/document-data.js';
import { DocumentsService } from '../../src/features/documents/documents.service.js';
import { foldForSearch } from '../../src/features/documents/search.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { client, plaintextHits } from '../health/world.js';
import { JPEG, multipart, seedVisit, storageOf } from '../health/seed.js';
import {
  documentWorld,
  grant,
  jpeg,
  pdf,
  seedDocument,
  storageBytes,
  storedObjects,
  upload,
} from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const files = (familyId: string) => t.prisma.storedFile.findMany({ where: { familyId } });
const runDeletes = async (familyId: string) => {
  const cleanup = t.app.get(FileCleanup);
  for (const file of await files(familyId)) await cleanup.run({ fileId: file.id });
};

describe('upload', () => {
  it('stores no plaintext of the file or the title, in storage or database', async () => {
    const w = await documentWorld(t);
    const content = jpeg('MARKER-CONTENT ');
    const created = await upload(t, w, w.owner, {
      content,
      title: 'MARKER-TITLE',
      category: 'MEDICAL_REPORT',
      documentOn: '2026-03-01',
    }).expect(201);
    expect(created.body).toMatchObject({
      title: 'MARKER-TITLE',
      category: 'MEDICAL_REPORT',
      documentOn: '2026-03-01',
      mimeType: 'image/jpeg',
      size: content.length,
      editable: true,
    });
    const objects = await storedObjects(t);
    expect(objects.length).toBeGreaterThan(0);
    for (const object of objects) expect(object.includes('MARKER')).toBe(false);
    expect(await plaintextHits(t, ['MARKER'])).toEqual([]);
    expect(await storageBytes(t, w.familyId)).toBe(content.length);
  });

  it.each([
    ['HTML', Buffer.from('<html><script>alert(1)</script></html>')],
    ['GIF', Buffer.from('GIF89a synthetic body')],
    ['a PDF with a prefix', Buffer.from('<!-- -->%PDF-1.7 synthetic')],
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
  ])('refuses %s whatever the name and type say', async (_, content) => {
    const w = await documentWorld(t);
    await upload(t, w, w.owner, { content }).expect(415);
    expect(await files(w.familyId)).toEqual([]);
  });

  it('keeps a polyglot as the type of its signature only', async () => {
    const w = await documentWorld(t);
    const content = Buffer.concat([pdf(), Buffer.from('<script>alert(1)</script>')]);
    const { body } = await upload(t, w, w.owner, { content }).expect(201);
    expect(body.mimeType).toBe('application/pdf');
  });

  it('refuses more than 20 MB and leaves nothing behind', async () => {
    const w = await documentWorld(t);
    const content = Buffer.concat([JPEG, Buffer.alloc(20 * 1024 * 1024)]);
    await upload(t, w, w.owner, { content }).expect(413);
    expect(await files(w.familyId)).toEqual([]);
    expect(await storageBytes(t, w.familyId)).toBe(0);
  });

  it('checks the text parts and wants them before the file', async () => {
    const w = await documentWorld(t);
    const bad = await upload(t, w, w.owner, { title: '', category: 'SECRET' }).expect(400);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path)).toEqual(
      expect.arrayContaining(['title', 'category']),
    );
    await upload(t, w, w.owner, { title: 'x'.repeat(5000) }).expect(400);
    const { type, body } = multipart(JPEG, 'file');
    await request(t.server)
      .post(w.documents)
      .set(bearer(w.owner.token))
      .set('Content-Type', type)
      .send(body)
      .expect(400);
    expect(await files(w.familyId)).toEqual([]);
  });

  it('needs the consent of the one who uploads, and stops when it is withdrawn midway', async () => {
    const w = await documentWorld(t);
    await t.prisma.consent.deleteMany({
      where: { familyId: w.familyId, userId: w.owner.userId, kind: 'DOCUMENTS' },
    });
    const refused = await upload(t, w, w.owner).expect(409);
    expect(refused.body.error.code).toBe('CONSENT_REQUIRED');
    expect(await files(w.familyId)).toEqual([]);

    await grant(t, w.familyId, w.owner.userId, 'DOCUMENTS');
    const storage = storageOf(t);
    const put = storage.put.bind(storage);
    const spy = vi.spyOn(storage, 'put').mockImplementationOnce(async (key, content) => {
      await put(key, content);
      await client(t, w.owner)
        .post(`${w.base}/consents/DOCUMENTS/withdraw`, { confirm: true })
        .expect(200);
    });
    await upload(t, w, w.owner).expect(409);
    spy.mockRestore();
    expect(await files(w.familyId)).toEqual([]);
    expect(await t.prisma.document.count({ where: { familyId: w.familyId } })).toBe(0);
    expect(await storageBytes(t, w.familyId)).toBe(0);
  });

  it('lets ten documents through on the free plan, also when they arrive together', async () => {
    const w = await documentWorld(t);
    for (let i = 0; i < 9; i++) await seedDocument(t, w, w.owner.userId);
    const statuses = await Promise.all(
      Array.from({ length: 4 }, () => upload(t, w, w.owner).then((r) => r.status)),
    );
    expect(statuses.sort()).toEqual([201, 402, 402, 402]);
    expect(await t.prisma.document.count({ where: { familyId: w.familyId } })).toBe(10);
    expect(await files(w.familyId)).toHaveLength(10);
  });

  it('holds 5 GB against uploads and photos together', async () => {
    const w = await documentWorld(t, { paid: true });
    const content = jpeg();
    await t.prisma.family.update({
      where: { id: w.familyId },
      data: { storageBytes: 5n * 1024n ** 3n - BigInt(content.length) },
    });
    const statuses = await Promise.all([
      upload(t, w, w.owner, { content }).then((r) => r.status),
      upload(t, w, w.second, { content }).then((r) => r.status),
    ]);
    expect(statuses.sort()).toEqual([201, 402]);
    const photo = multipart(JPEG);
    await request(t.server)
      .put(`${w.child}/photo`)
      .set(bearer(w.owner.token))
      .set('Content-Type', photo.type)
      .send(photo.body)
      .expect(402);
  });

  it('leaves no orphan when any step fails', async () => {
    const w = await documentWorld(t);
    const storage = storageOf(t);
    const before = (await storedObjects(t)).length;
    const failPut = vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('no storage'));
    await upload(t, w, w.owner).expect(500);
    failPut.mockRestore();
    // The object is written, the last transaction fails.
    const put = storage.put.bind(storage);
    const failLate = vi.spyOn(storage, 'put').mockImplementationOnce(async (key, content) => {
      await put(key, content);
      await t.prisma.child.update({
        where: { id: w.childId },
        data: { status: 'DELETION_PENDING' },
      });
    });
    await upload(t, w, w.owner).expect(404);
    failLate.mockRestore();
    expect(await files(w.familyId)).toEqual([]);
    expect((await storedObjects(t)).length).toBe(before);
    expect(await storageBytes(t, w.familyId)).toBe(0);
  });

  it('removes the object also when the file row went with its family', async () => {
    const w = await documentWorld(t);
    const storage = storageOf(t);
    const before = (await storedObjects(t)).length;
    const put = storage.put.bind(storage);
    const spy = vi.spyOn(storage, 'put').mockImplementationOnce(async (key, content) => {
      await put(key, content);
      await t.prisma.storedFile.deleteMany({ where: { familyId: w.familyId } });
    });
    await upload(t, w, w.owner).expect(409);
    spy.mockRestore();
    expect((await storedObjects(t)).length).toBe(before);
  });

  it('confirms a stored document whatever follows the file', async () => {
    const w = await documentWorld(t);
    const boundary = 'kp-test-boundary';
    const part = (name: string, value: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    await new Promise<void>((resolve) => void t.server.listen(0, resolve));
    const { port } = t.server.address() as AddressInfo;
    const status = await new Promise<number>((resolve, reject) => {
      const call = httpRequest(
        {
          port,
          method: 'POST',
          path: w.documents,
          headers: {
            authorization: `Bearer ${w.owner.token}`,
            'content-type': `multipart/form-data; boundary=${boundary}`,
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode!);
        },
      );
      call.on('error', reject);
      call.write(part('title', 'Scan') + part('category', 'OTHER'));
      call.write(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\n`,
      );
      call.write(JPEG);
      call.write(`\r\n${part('surprise', 'x').slice(0, 40)}`);
      const stored = async () =>
        (await t.prisma.document.count({ where: { familyId: w.familyId } })) === 1;
      void expect
        .poll(stored, { timeout: 10_000 })
        .toBe(true)
        .then(() => call.end(`${part('surprise', 'x').slice(40)}--${boundary}--\r\n`), reject);
    });
    t.server.close();
    expect(status).toBe(201);
    expect(await t.prisma.document.count({ where: { familyId: w.familyId } })).toBe(1);
  });

  it('gives up an upload that died, and removes its object', async () => {
    const w = await documentWorld(t);
    const { id, fileId, storageKey } = await seedDocument(t, w, w.owner.userId);
    // As a crash after the object was written leaves it: a row in UPLOADING and no document.
    await t.prisma.document.delete({ where: { id } });
    await t.prisma.storedFile.update({
      where: { id: fileId },
      data: { status: 'UPLOADING', createdAt: new Date(Date.now() - STALE_UPLOAD_MS - 1000) },
    });
    await t.app.get(FileCleanup).run({ fileId });
    expect(await files(w.familyId)).toEqual([]);
    expect(await storageOf(t).size(storageKey)).toBeNull();
  });
});

describe('list and search', () => {
  it('lets other requests through while it compares titles, and is limited per user', async () => {
    const w = await documentWorld(t);
    const { id } = await seedDocument(t, w, w.owner.userId);
    const [row] = await t.prisma.document.findMany({ where: { id } });
    const many = Array.from({ length: 2000 }, () => row!);
    vi.spyOn(t.prisma.document, 'findMany').mockResolvedValueOnce(many as never);
    let turns = 0;
    let open = true;
    const count = () => {
      turns += 1;
      if (open) setImmediate(count);
    };
    count();
    const service = t.app.get(DocumentsService);
    const list = await service.list(w.familyId, w.owner.userId, { q: 'nothing', limit: 20 });
    open = false;
    expect(list.documents).toEqual([]);
    expect(turns).toBeGreaterThan(2000 / 50);
    const search = () => client(t, w.owner).get(`${w.base}/documents?q=x`);
    const answers = await Promise.all(Array.from({ length: 62 }, search));
    const codes = answers.map((a) => a.status);
    expect(codes.filter((code) => code === 200)).toHaveLength(59);
    expect(codes.filter((code) => code === 429)).toHaveLength(3);
    // A list without a query costs little and stays open.
    await client(t, w.owner).get(`${w.base}/documents`).expect(200);
  });

  it('folds case and diacritics in Polish and Ukrainian titles', async () => {
    const w = await documentWorld(t, { paid: true });
    const titles = ['Zaświadczenie od ŁUKASZA', 'Довідка з поліклініки', 'Поліс № 5 Йосип', 'Ёлка'];
    for (const title of titles) await seedDocument(t, w, w.owner.userId, { title });
    const search = async (q: string) => {
      const response = await client(t, w.owner)
        .get(`${w.base}/documents?q=${encodeURIComponent(q)}`)
        .expect(200);
      return response.body.documents.map((d: { title: string }) => d.title);
    };
    expect(await search('zaswiadczenie od lukasza')).toEqual([titles[0]]);
    expect(await search('ДОВІДКА')).toEqual([titles[1]]);
    expect(await search('йосип')).toEqual([titles[2]]);
    expect(await search('елка')).toEqual([titles[3]]);
    expect(await search('иосип')).toEqual([]);
    expect(foldForSearch('Zaświadczenie'.normalize('NFD'))).toBe('zaswiadczenie');
  });

  it('filters by child, category and date, and pages with a cursor', async () => {
    const w = await documentWorld(t, { paid: true });
    for (let i = 1; i <= 5; i++) {
      await upload(t, w, w.owner, {
        title: `Note ${i}`,
        category: i % 2 ? 'INSURANCE' : 'OTHER',
        documentOn: `2026-0${i}-10`,
      }).expect(201);
    }
    const get = async (query: string) =>
      (await client(t, w.owner).get(`${w.base}/documents?${query}`).expect(200)).body as {
        documents: { title: string }[];
        nextCursor: string | null;
      };
    const titles = async (query: string) => (await get(query)).documents.map((d) => d.title);
    expect(await titles('category=INSURANCE')).toEqual(['Note 5', 'Note 3', 'Note 1']);
    expect(await titles('from=2026-02-10&to=2026-03-10')).toEqual(['Note 3', 'Note 2']);
    expect(await titles(`childId=${randomUUID()}`)).toEqual([]);
    for (const q of ['', 'note']) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await get(`limit=2&q=${q}${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.documents.map((d) => d.title));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual(['Note 5', 'Note 4', 'Note 3', 'Note 2', 'Note 1']);
    }
    await client(t, w.owner).get(`${w.base}/documents?cursor=nonsense`).expect(400);
  });

  it('keeps the first ten editable after the plan ended', async () => {
    const w = await documentWorld(t);
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const createdAt = new Date(Date.now() - (20 - i) * 1000);
      ids.push((await seedDocument(t, w, w.owner.userId, { createdAt })).id);
    }
    const as = client(t, w.owner);
    await as.patch(`${w.documents}/${ids[9]}`, { title: 'New' }).expect(200);
    const refused = await as.patch(`${w.documents}/${ids[10]}`, { title: 'New' }).expect(402);
    expect(refused.body.error.code).toBe('PLAN_LIMIT');
    expect((await as.get(`${w.documents}/${ids[10]}`).expect(200)).body.editable).toBe(false);
    await as.del(`${w.documents}/${ids[10]}`).expect(204);
  });
});

describe('deletion', () => {
  async function attached() {
    const w = await documentWorld(t);
    const document = await seedDocument(t, w, w.owner.userId);
    const visitId = await seedVisit(t, w, w.owner.userId);
    await t.prisma.visitDocument.create({
      data: { visitId, documentId: document.id, childId: w.childId },
    });
    const vaccine = await t.prisma.vaccineRecord.create({
      data: {
        id: randomUUID(),
        familyId: w.familyId,
        childId: w.childId,
        doseKey: 'UA-MMR-1',
        documentId: document.id,
        consentUserId: w.owner.userId,
      },
    });
    return { w, ...document, visitId, vaccineId: vaccine.id };
  }

  async function expectGone(a: Awaited<ReturnType<typeof attached>>) {
    expect(await t.prisma.document.count({ where: { familyId: a.w.familyId } })).toBe(0);
    expect(await t.prisma.visit.count({ where: { id: a.visitId } })).toBe(1);
    const vaccine = await t.prisma.vaccineRecord.findUniqueOrThrow({ where: { id: a.vaccineId } });
    expect(vaccine.documentId).toBeNull();
    await runDeletes(a.w.familyId);
    expect(await files(a.w.familyId)).toEqual([]);
    expect(await storageOf(t).size(a.storageKey)).toBeNull();
    expect(await storageBytes(t, a.w.familyId)).toBe(0);
  }

  it('detaches from visits and vaccinations, then removes the object', async () => {
    const a = await attached();
    await client(t, a.w.owner).del(`${a.w.documents}/${a.id}`).expect(204);
    await expectGone(a);
  });

  it('keeps the row until the storage takes the deletion', async () => {
    const a = await attached();
    const storage = storageOf(t);
    const spy = vi.spyOn(storage, 'delete').mockRejectedValue(new Error('down'));
    await client(t, a.w.owner).del(`${a.w.documents}/${a.id}`).expect(204);
    await expect(t.app.get(FileCleanup).run({ fileId: a.fileId })).rejects.toThrow();
    expect((await files(a.w.familyId))[0]!.status).toBe('DELETING');
    spy.mockRestore();
    await expectGone(a);
  });

  it('erases on withdrawal what the second parent added, everything for the owner', async () => {
    const a = await attached();
    const own = await seedDocument(t, a.w, a.w.second.userId);
    const withdraw = (who: typeof a.w.owner, confirm: boolean) =>
      client(t, who).post(`${a.w.base}/consents/DOCUMENTS/withdraw`, { confirm });
    expect((await withdraw(a.w.second, false).expect(200)).body.counts).toEqual({ documents: 1 });
    await withdraw(a.w.second, true).expect(200);
    expect(await t.prisma.document.count({ where: { id: own.id } })).toBe(0);
    expect(await t.prisma.document.count({ where: { id: a.id } })).toBe(1);
    await withdraw(a.w.owner, true).expect(200);
    await expectGone(a);
  });

  it('releases the files of a purged child', async () => {
    const a = await attached();
    await t.prisma.$transaction((tx) =>
      t.app.get(ChildPurger).run(tx, { familyId: a.w.familyId, childId: a.w.childId }),
    );
    await runDeletes(a.w.familyId);
    expect(await files(a.w.familyId)).toEqual([]);
    expect(await storageOf(t).size(a.storageKey)).toBeNull();
    expect(await storageBytes(t, a.w.familyId)).toBe(0);
  });

  it('sweeps up a file that lost its document', async () => {
    const w = await documentWorld(t);
    const createdAt = new Date(Date.now() - STALE_UPLOAD_MS - 1000);
    const { id, storageKey } = await seedDocument(t, w, w.owner.userId, { createdAt });
    await t.prisma.document.delete({ where: { id } });
    await t.app.get(DocumentData).sweep();
    await runDeletes(w.familyId);
    expect(await files(w.familyId)).toEqual([]);
    expect(await storageOf(t).size(storageKey)).toBeNull();
    expect(await storageBytes(t, w.familyId)).toBe(0);
  });
});
