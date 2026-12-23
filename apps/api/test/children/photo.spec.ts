import http from 'node:http';
import { type AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobRunner } from '../../src/core/jobs/job-runner.js';
import { bearer } from '../helpers/auth.js';
import { FileCleanup, STALE_UPLOAD_MS } from '../../src/features/children/file-cleanup.js';
import { PHOTO_MAX_BYTES } from '../../src/features/children/photo-upload.js';
import { JPEG, multipart, storageOf } from '../health/seed.js';
import {
  client,
  familyWorld,
  plaintextHits,
  startApp,
  type FamilyWorld,
  type TestApp,
} from '../health/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const put = (w: FamilyWorld) =>
  request(t.server).put(`${w.child}/photo`).set(bearer(w.owner.token));
const upload = (w: FamilyWorld, content = JPEG, name = 'photo') => {
  const { type, body } = multipart(content, name);
  return put(w).set('Content-Type', type).send(body);
};
const download = (w: FamilyWorld, who = w.owner) =>
  client(t, who)
    .get(`${w.child}/photo`)
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    });

const files = (familyId: string) => t.prisma.storedFile.findMany({ where: { familyId } });
const used = async (familyId: string) =>
  Number((await t.prisma.family.findUniqueOrThrow({ where: { id: familyId } })).storageBytes);
const exists = async (key: string) => (await storageOf(t).size(key)) !== null;

/** Objects under the storage root: none may be left without a row. */
async function objects(): Promise<number> {
  const { readdir } = await import('node:fs/promises');
  return readdir(t.env.STORAGE_FS_PATH!).then(
    (names) => names.length,
    () => 0,
  );
}

describe('child photo', () => {
  it('is stored encrypted, served to every role and counted in the storage', async () => {
    const w = await familyWorld(t);
    const { body } = await upload(w).expect(200);
    expect(body.hasPhoto).toBe(true);
    const [file] = await files(w.familyId);
    expect(file).toMatchObject({ status: 'READY', mimeType: 'image/jpeg' });
    expect(Number(file!.plainSize)).toBe(JPEG.length);
    expect(await used(w.familyId)).toBe(JPEG.length);
    const chunks: Buffer[] = [];
    for await (const chunk of await storageOf(t).get(file!.storageKey)) chunks.push(chunk);
    expect(Buffer.concat(chunks).includes('synthetic jpeg')).toBe(false);
    expect(await plaintextHits(t, ['synthetic jpeg'])).toEqual([]);

    const served = await download(w, w.relative).expect(200);
    expect(served.body).toEqual(JPEG);
    expect(served.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'content-length': String(JPEG.length),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': 'sandbox',
      'content-disposition': 'inline; filename="photo.jpg"',
    });
  });

  it('keeps the large limit and several chunks', async () => {
    const w = await familyWorld(t);
    const large = Buffer.alloc(PHOTO_MAX_BYTES, 7);
    JPEG.copy(large);
    await upload(w, large).expect(200);
    expect((await download(w).expect(200)).body.equals(large)).toBe(true);
  });

  it('replaces and deletes without leaving the old object', async () => {
    const w = await familyWorld(t);
    await upload(w).expect(200);
    const [first] = await files(w.familyId);
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(50, 1)]);
    await upload(w, png).expect(200);
    const after = await files(w.familyId);
    expect(after).toHaveLength(1);
    expect(after[0]!.mimeType).toBe('image/png');
    expect(await exists(first!.storageKey)).toBe(false);
    expect(await used(w.familyId)).toBe(png.length);

    await client(t, w.owner).del(`${w.child}/photo`).expect(204);
    await client(t, w.owner).del(`${w.child}/photo`).expect(204);
    expect(await files(w.familyId)).toEqual([]);
    expect(await exists(after[0]!.storageKey)).toBe(false);
    expect(await used(w.familyId)).toBe(0);
    await download(w).expect(404);
  });

  it('serialises parallel uploads to one photo', async () => {
    const w = await familyWorld(t);
    const responses = await Promise.all([upload(w), upload(w), upload(w)]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await files(w.familyId)).toHaveLength(1);
    expect(await used(w.familyId)).toBe(JPEG.length);
  });
});

describe('failed uploads leave nothing behind', () => {
  const oversize = () => {
    const large = Buffer.alloc(PHOTO_MAX_BYTES + 5, 7);
    JPEG.copy(large);
    return large;
  };

  it.each([
    ['a file that is not an image', () => Buffer.from('%PDF-1.4 synthetic'), 415, 'FILE_TYPE'],
    ['an empty file', () => Buffer.alloc(0), 415, 'FILE_TYPE'],
    ['a file over the limit', oversize, 413, 'FILE_TOO_LARGE'],
  ])('%s', async (_, content, status, code) => {
    const w = await familyWorld(t);
    const before = await objects();
    const response = await upload(w, content()).expect(status);
    expect(response.body.error.code).toBe(code);
    expect(await files(w.familyId)).toEqual([]);
    expect(await objects()).toBe(before);
  });

  it('a body without the file, or not multipart at all', async () => {
    const w = await familyWorld(t);
    const missing = await upload(w, JPEG, 'other').expect(400);
    expect(missing.body.error.fields).toEqual([{ path: 'photo', code: 'required' }]);
    await client(t, w.owner).put(`${w.child}/photo`, { photo: 'x' }).expect(415);
  });

  it('a body that stops in the middle', async () => {
    const w = await familyWorld(t);
    const before = await objects();
    const { type, body } = multipart(JPEG);
    await put(w)
      .set('Content-Type', type)
      .send(body.subarray(0, body.length - 30))
      .expect(400);
    expect(await files(w.familyId)).toEqual([]);
    expect(await objects()).toBe(before);
  });

  it('a client that goes away', async () => {
    const w = await familyWorld(t);
    const before = await objects();
    const server = http.createServer(t.app.getHttpAdapter().getInstance());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { type, body } = multipart(Buffer.concat([JPEG, Buffer.alloc(300_000, 1)]));
    const request = http.request({
      port: (server.address() as AddressInfo).port,
      method: 'PUT',
      path: `${w.child}/photo`,
      headers: {
        Authorization: `Bearer ${w.owner.token}`,
        'Content-Type': type,
        'Content-Length': body.length,
      },
    });
    request.on('error', () => undefined);
    request.write(body.subarray(0, 200_000));
    await vi.waitFor(async () => expect(await files(w.familyId)).toHaveLength(1));
    request.destroy();
    await vi.waitFor(async () => {
      expect(await files(w.familyId)).toEqual([]);
      expect(await objects()).toBe(before);
    });
    server.close();
  });

  it('a storage that fails', async () => {
    const w = await familyWorld(t);
    const put = vi.spyOn(storageOf(t), 'put').mockRejectedValueOnce(new Error('disk'));
    await upload(w).expect(500);
    put.mockRestore();
    expect(await files(w.familyId)).toEqual([]);
    expect(await used(w.familyId)).toBe(0);
  });

  it('a full storage: the object is removed and the old photo stays', async () => {
    const w = await familyWorld(t);
    await upload(w).expect(200);
    const [old] = await files(w.familyId);
    await t.prisma.family.update({
      where: { id: w.familyId },
      data: { storageBytes: 5n * 1024n ** 3n },
    });
    const bigger = Buffer.concat([JPEG, Buffer.alloc(100, 1)]);
    const response = await upload(w, bigger).expect(402);
    expect(response.body.error.code).toBe('PLAN_LIMIT');
    expect(await files(w.familyId)).toEqual([old]);
    expect((await download(w).expect(200)).body).toEqual(JPEG);
  });

  it('keeps an attached photo when the commit reports an error', async () => {
    const w = await familyWorld(t);
    const original = t.prisma.$transaction.bind(t.prisma) as (...args: unknown[]) => Promise<never>;
    let calls = 0;
    const commit = vi.spyOn(t.prisma, '$transaction').mockImplementation((async (
      ...args: unknown[]
    ) => {
      const result = await original(...args);
      // The second transaction attaches the file: committed, but the answer is lost.
      calls += 1;
      if (calls === 2) throw new Error('connection lost');
      return result;
    }) as never);
    await upload(w).expect(500);
    commit.mockRestore();
    expect(await files(w.familyId)).toMatchObject([{ status: 'READY' }]);
    expect((await download(w).expect(200)).body).toEqual(JPEG);
  });

  it('an object that cannot be deleted is retried by the job', async () => {
    const w = await familyWorld(t);
    await upload(w).expect(200);
    const [old] = await files(w.familyId);
    const remove = vi.spyOn(storageOf(t), 'delete').mockRejectedValueOnce(new Error('down'));
    await upload(w).expect(200);
    remove.mockRestore();
    expect(await files(w.familyId)).toHaveLength(2);
    expect(await exists(old!.storageKey)).toBe(true);
    // One tick takes a few jobs, and other tests may have left some in front.
    while ((await t.app.get(JobRunner).tick()) > 0);
    expect(await files(w.familyId)).toHaveLength(1);
    expect(await exists(old!.storageKey)).toBe(false);
  });

  it('an upload abandoned for an hour is deleted with its object by its job', async () => {
    const w = await familyWorld(t);
    await upload(w).expect(200);
    const [file] = await files(w.familyId);
    await t.prisma.child.update({ where: { id: w.childId }, data: { photoFileId: null } });
    const age = (ms: number) =>
      t.prisma.storedFile.update({
        where: { id: file!.id },
        data: { status: 'UPLOADING', createdAt: new Date(Date.now() - ms) },
      });
    const job = await t.prisma.job.findUniqueOrThrow({
      where: { dedupeKey: `file:${file!.id}:stale` },
    });
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + STALE_UPLOAD_MS);
    await age(60_000);
    await t.app.get(FileCleanup).run(job.payload);
    expect(await files(w.familyId)).toHaveLength(1);
    await age(STALE_UPLOAD_MS + 1000);
    await t.app.get(FileCleanup).run(job.payload);
    expect(await files(w.familyId)).toEqual([]);
    expect(await exists(file!.storageKey)).toBe(false);
  });
});
