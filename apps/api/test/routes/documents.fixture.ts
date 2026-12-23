import { grant, jpeg, seedDocument } from '../documents/support.js';
import { multipart } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const F = '/families/:familyId';
const D = `${F}/children/:childId/documents`;
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const item = async ({ t, familyId, childId, owner }: World) => ({
  itemId: (await seedDocument(t, { familyId, childId }, owner.userId)).id,
});
async function consented({ t, familyId, self }: World) {
  if (self) await grant(t, familyId, self.userId, 'DOCUMENTS').catch(() => undefined);
}

export default [
  { route: `GET ${F}/documents`, expected: parents(200) },
  {
    route: `GET ${D}/:itemId`,
    expected: parents(200),
    arrange: async (world) => ({ params: await item(world) }),
  },
  {
    route: `POST ${D}`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      const { type, body } = multipart(jpeg(), 'file');
      const boundary = type.split('=')[1]!;
      const fields = ['title:Matrix', 'category:OTHER'].map((pair) => {
        const [name, value] = pair.split(':');
        return `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      });
      return {
        headers: { 'Content-Type': type },
        body: Buffer.concat([Buffer.from(fields.join('')), body]),
      };
    },
  },
  {
    route: `PATCH ${D}/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      return { params: await item(world), body: { title: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${D}/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await item(world) }),
  },
] satisfies RouteFixture[];
