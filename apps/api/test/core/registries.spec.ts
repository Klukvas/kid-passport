import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Tx } from '../../src/core/prisma/prisma.service.js';
import {
  ChildPurger,
  ConsentEraser,
  MembershipEnded,
  type Eraser,
  type ErasureScope,
} from '../../src/core/registries/registries.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { createFamily } from '../helpers/factories.js';

let t: TestApp;
let family: string;

beforeAll(async () => {
  t = await startApp();
  family = await createFamily(t.prisma);
});
afterAll(() => t.close());

/** A visible effect of one handler: a row written through the transaction it was given. */
const trace = (tx: Tx, name: string) =>
  tx.job.create({
    data: { id: randomUUID(), kind: name, dedupeKey: name, payload: {}, runAt: new Date() },
  });
const traces = async (prefix: string) =>
  (await t.prisma.job.findMany({ where: { kind: { startsWith: prefix } } }))
    .map((job) => job.kind)
    .sort();

const childEvent = () => ({ familyId: family, childId: randomUUID() });
const memberEvent = () => ({
  familyId: family,
  membershipId: randomUUID(),
  userId: randomUUID(),
  role: 'PARENT' as const,
});

describe.each([
  ['ChildPurger', () => new ChildPurger(), childEvent],
  ['MembershipEnded', () => new MembershipEnded(), memberEvent],
])('%s', (name, create, event) => {
  type Run = (tx: Tx, event: unknown) => Promise<void>;
  type Register = (hook: (tx: Tx, event: unknown) => Promise<void>) => void;

  function setup(fail: boolean) {
    const hooks = create() as unknown as { run: Run; register: Register };
    const seen: unknown[] = [];
    const prefix = `${name}-${fail ? 'fail' : 'ok'}`;
    for (const step of ['a', 'b', 'c']) {
      hooks.register(async (tx, received) => {
        seen.push(received);
        await trace(tx, `${prefix}-${step}`);
        if (fail && step === 'b') throw new Error('hook failed');
      });
    }
    const given = event();
    const run = () =>
      t.prisma.$transaction(async (tx) => {
        await trace(tx, `${prefix}-caller`);
        await hooks.run(tx, given);
      });
    return { run, seen, given, prefix };
  }

  it('runs every registered handler in the caller transaction', async () => {
    const { run, seen, given, prefix } = setup(false);
    await run();
    expect(seen).toEqual([given, given, given]);
    expect(await traces(prefix)).toEqual(['a', 'b', 'c', 'caller'].map((s) => `${prefix}-${s}`));
  });

  it('rolls everything back when one handler fails', async () => {
    const { run, seen, prefix } = setup(true);
    await expect(run()).rejects.toThrow('hook failed');
    expect(seen).toHaveLength(2);
    expect(await traces(prefix)).toEqual([]);
  });

  it('is provided as one shared instance by the application', () => {
    const type = create().constructor as typeof ChildPurger;
    expect(t.app.get(type)).toBe(t.app.get(type));
  });
});

describe('ConsentEraser', () => {
  function setup(prefix: string, failing?: string) {
    const registry = new ConsentEraser();
    const eraser = (section: string, kind: Eraser['kind'], rows: number): Eraser => ({
      kind,
      section,
      count: async () => rows,
      ids: async () => [],
      erase: async (tx) => {
        await trace(tx, `${prefix}-${section}`);
        if (section === failing) throw new Error('eraser failed');
        return rows;
      },
    });
    registry.register(eraser('allergies', 'HEALTH_DATA', 2));
    registry.register(eraser('visits', 'HEALTH_DATA', 3));
    registry.register(eraser('documents', 'DOCUMENTS', 4));
    return registry;
  }
  const scope = () => ({ familyId: family, consentUserId: randomUUID() });

  it('counts and erases every section of the withdrawn kind, and only that kind', async () => {
    const registry = setup('erase');
    const expected = { allergies: 2, visits: 3 };
    expect(await registry.count(t.prisma, 'HEALTH_DATA', scope())).toEqual(expected);
    expect(await traces('erase')).toEqual([]);
    await t.prisma.$transaction(async (tx) => {
      expect(await registry.erase(tx, 'HEALTH_DATA', scope())).toEqual(expected);
    });
    expect(await traces('erase')).toEqual(['erase-allergies', 'erase-visits']);
  });

  it('takes the whole family only when the scope says so', async () => {
    const registry = setup('scope');
    for (const missing of [{ familyId: family }, { familyId: family, consentUserId: undefined }]) {
      await expect(
        registry.count(t.prisma, 'HEALTH_DATA', missing as unknown as ErasureScope),
      ).rejects.toThrow(/scope/);
    }
    expect(await registry.count(t.prisma, 'DOCUMENTS', { familyId: family, all: true })).toEqual({
      documents: 4,
    });
  });

  it('refuses a scope with an empty or contradictory part', async () => {
    const registry = setup('strict');
    const consentUserId = randomUUID();
    for (const scope of [
      { familyId: '', all: true },
      { familyId: undefined, consentUserId },
      { familyId: family, all: true, consentUserId },
      { familyId: family, all: true, consentUserId: undefined },
      { familyId: family, consentUserId, createdBefore: undefined },
      { familyId: family, all: true, createdBefore: null },
    ]) {
      await expect(
        t.prisma.$transaction((tx) =>
          registry.erase(tx, 'HEALTH_DATA', scope as unknown as ErasureScope),
        ),
      ).rejects.toThrow(/erasure scope/);
    }
    expect(await traces('strict')).toEqual([]);
    const createdBefore = new Date();
    expect(
      await registry.count(t.prisma, 'DOCUMENTS', { familyId: family, all: true, createdBefore }),
    ).toEqual({ documents: 4 });
  });

  it('rolls back the withdrawal when one eraser fails', async () => {
    const registry = setup('broken', 'visits');
    await expect(
      t.prisma.$transaction(async (tx) => {
        await trace(tx, 'broken-caller');
        await registry.erase(tx, 'HEALTH_DATA', scope());
      }),
    ).rejects.toThrow('eraser failed');
    expect(await traces('broken')).toEqual([]);
  });
});
