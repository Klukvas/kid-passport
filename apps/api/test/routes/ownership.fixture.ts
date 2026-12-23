import { randomUUID } from 'node:crypto';
import { hashToken } from '../../src/core/auth/tokens.js';
import { createPerson } from '../helpers/family.js';
import { everyone, table, type RouteFixture, type World } from './world.js';

const O = '/families/:familyId/ownership-transfers';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

/** The second parent: the actor if it is one, otherwise someone new. */
async function secondParent({ t, familyId, actor, self }: World) {
  if (actor === 'parent') return self!.membershipId!;
  return (await createPerson(t, { familyId, role: 'PARENT' })).membershipId!;
}

/** A waiting request of the second parent. */
async function pending(world: World, token: string = randomUUID()) {
  const { t, familyId, owner } = world;
  const id = randomUUID();
  await t.prisma.ownershipTransfer.create({
    data: {
      id,
      familyId,
      fromMembershipId: owner.membershipId!,
      toMembershipId: await secondParent(world),
      kind: 'RECOVERY',
      objectionTokenHash: hashToken(token),
      effectiveAt: new Date(Date.now() + 86_400_000),
    },
  });
  return id;
}

export default [
  { route: `GET ${O}`, expected: parents(200) },
  {
    // The owner hands over, the second parent asks.
    route: `POST ${O}`,
    expected: parents(201),
    arrange: async (world) => ({
      body:
        world.actor === 'owner'
          ? { kind: 'DIRECT', toMembershipId: await secondParent(world) }
          : { kind: 'RECOVERY' },
    }),
  },
  {
    route: `POST ${O}/:itemId/object`,
    expected: table(200, 403, 403, 403, 404, 404, 404, 404, 401),
    arrange: async (world) => ({ params: { itemId: await pending(world) } }),
  },
  {
    route: `POST ${O}/:itemId/cancel`,
    expected: table(403, 200, 403, 403, 404, 404, 404, 404, 401),
    arrange: async (world) => ({ params: { itemId: await pending(world) } }),
  },
  {
    route: 'POST /ownership-transfers/object-by-token',
    expected: { ...everyone(200), purgingFamily: 404 },
    arrange: async (world) => {
      const token = `${randomUUID()}-abcdef`;
      await pending(world, token);
      return { body: { token } };
    },
  },
] satisfies RouteFixture[];
