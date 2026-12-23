import { type TestApp } from '../helpers/app.js';
import { later } from '../helpers/factories.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';

export const ACTORS = [
  'owner',
  'parent',
  'relative',
  'nanny',
  'expiredNanny',
  'removed',
  'stranger',
  /** The owner of a family that is being purged. */
  'purgingFamily',
  'anonymous',
] as const;
export type Actor = (typeof ACTORS)[number];
export type Expected = Record<Actor, number>;

type Statuses = [number, number, number, number, number, number, number, number, number];

/** Statuses in the order of `ACTORS`. */
export const table = (...statuses: Statuses) =>
  Object.fromEntries(ACTORS.map((actor, i) => [actor, statuses[i]])) as Expected;

export const everyone = (status: number) =>
  Object.fromEntries(ACTORS.map((actor) => [actor, status])) as Expected;
export const signedIn = (status: number): Expected => ({ ...everyone(status), anonymous: 401 });

/** A fresh family for one request, so that destructive routes do not disturb each other. */
export interface World {
  t: TestApp;
  actor: Actor;
  familyId: string;
  childId: string;
  owner: Person;
  /** Who sends the request; null for the anonymous actor. */
  self: Person | null;
}

export interface RouteRequest {
  /** `familyId` and `childId` of the world are filled in by default. */
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: object;
  headers?: Record<string, string>;
}

export interface RouteFixture {
  /** "METHOD /path" as the application registers it. */
  route: string;
  expected: Expected;
  /** The route is served as written, without the /v1 prefix. */
  absolute?: boolean;
  /** Only website sessions: the same request with an app's bearer token is refused with 403. */
  webOnly?: boolean;
  /** The route needs the family plan. */
  paid?: boolean;
  arrange?: (world: World) => RouteRequest | Promise<RouteRequest>;
}

export async function buildWorld(t: TestApp, actor: Actor, paid = false): Promise<World> {
  const { familyId, childId } = await createKeyedFamily(t);
  if (paid) {
    await t.prisma.familyEntitlement.create({
      data: { familyId, planKey: 'family', accessUntil: later() },
    });
  }
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const make: Record<Actor, () => Promise<Person | null>> = {
    owner: async () => owner,
    parent: () => createPerson(t, { familyId, role: 'PARENT' }),
    relative: () => createPerson(t, { familyId, role: 'RELATIVE' }),
    nanny: () => createPerson(t, { familyId, role: 'NANNY' }),
    expiredNanny: () => createPerson(t, { familyId, role: 'NANNY', expiresAt: later(-1000) }),
    removed: async () => {
      const person = await createPerson(t, { familyId, role: 'PARENT' });
      await t.prisma.membership.update({
        where: { id: person.membershipId },
        data: { status: 'REMOVED', endedAt: new Date() },
      });
      return person;
    },
    stranger: async () => {
      const other = await createKeyedFamily(t);
      return createPerson(t, { familyId: other.familyId, role: 'PARENT', isOwner: true });
    },
    purgingFamily: async () => {
      await t.prisma.family.update({ where: { id: familyId }, data: { status: 'PURGING' } });
      return owner;
    },
    anonymous: async () => null,
  };
  return { t, actor, familyId, childId, owner, self: await make[actor]() };
}
