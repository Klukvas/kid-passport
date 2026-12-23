import { Injectable } from '@nestjs/common';
import { type ConsentKind, type Role } from '@kp/shared';
import { type Db, type Tx } from '../prisma/prisma.service.js';

/** Features register their cleanup in `onModuleInit`; the owner of the event runs them all. */
class Hooks<T> {
  private readonly hooks: ((tx: Tx, event: T) => Promise<void>)[] = [];

  register(hook: (tx: Tx, event: T) => Promise<void>): void {
    this.hooks.push(hook);
  }

  async run(tx: Tx, event: T): Promise<void> {
    for (const hook of this.hooks) await hook(tx, event);
  }
}

/** Run before a child's rows are deleted. */
@Injectable()
export class ChildPurger extends Hooks<{ familyId: string; childId: string }> {}

export interface EndedMembership {
  familyId: string;
  membershipId: string;
  userId: string;
  /** The role that ended: a removal, a leave or a demotion from it. */
  role: Role;
}

@Injectable()
export class MembershipEnded extends Hooks<EndedMembership> {}

/** A second parent erases what they created (`consentUserId`); the owner erases everything. */
export type ErasureScope = {
  familyId: string;
  /** Only rows created before this moment. */
  createdBefore?: Date;
  /** Only these rows of the section. */
  ids?: string[];
} & ({ all: true; consentUserId?: never } | { consentUserId: string; all?: never });

export interface Eraser {
  kind: ConsentKind;
  /** Key in the counts shown before withdrawal. */
  section: string;
  count(db: Db, scope: ErasureScope): Promise<number>;
  erase(tx: Tx, scope: ErasureScope): Promise<number>;
  /** The rows in scope. A deferred erasure removes exactly these, whoever holds them by then. */
  ids(db: Db, scope: ErasureScope): Promise<string[]>;
}

/** Rows chosen for a deferred erasure, per section. */
export type Condemned = Record<string, string[]>;

/**
 * A value that turned out empty or undefined must never widen an erasure: to another family,
 * from one parent's rows to all of them, or to rows created after the withdrawal.
 */
function assertScope(scope: ErasureScope): void {
  if (!scope.familyId) throw new Error('erasure scope: familyId is missing');
  if (scope.all === true ? 'consentUserId' in scope : !scope.consentUserId) {
    throw new Error('erasure scope: either all or consentUserId');
  }
  if ('createdBefore' in scope && !(scope.createdBefore instanceof Date)) {
    throw new Error('erasure scope: createdBefore is not a date');
  }
  if ('ids' in scope && !Array.isArray(scope.ids)) {
    throw new Error('erasure scope: ids is not a list');
  }
}

@Injectable()
export class ConsentEraser {
  private readonly erasers: Eraser[] = [];

  register(eraser: Eraser): void {
    this.erasers.push(eraser);
  }

  /** What a reassigner has to cover as well, as "KIND/section". */
  sections(): string[] {
    return this.erasers.map(({ kind, section }) => `${kind}/${section}`);
  }

  count(db: Db, kind: ConsentKind, scope: ErasureScope) {
    return this.collect(kind, scope, (eraser) => eraser.count(db, scope));
  }

  erase(tx: Tx, kind: ConsentKind, scope: ErasureScope) {
    return this.collect(kind, scope, (eraser) => eraser.erase(tx, scope));
  }

  async ids(db: Db, kind: ConsentKind, scope: ErasureScope): Promise<Condemned> {
    assertScope(scope);
    const condemned: Condemned = {};
    for (const eraser of this.erasers.filter((e) => e.kind === kind)) {
      (condemned[eraser.section] ??= []).push(...(await eraser.ids(db, scope)));
    }
    return condemned;
  }

  /** Erases what `ids` returned; anything that came later is left alone. */
  async eraseCondemned(
    tx: Tx,
    kind: ConsentKind,
    when: { familyId: string; createdBefore: Date },
    condemned: Condemned,
  ): Promise<void> {
    for (const eraser of this.erasers.filter((e) => e.kind === kind)) {
      const scope: ErasureScope = { ...when, all: true, ids: condemned[eraser.section] ?? [] };
      assertScope(scope);
      await eraser.erase(tx, scope);
    }
  }

  private async collect(
    kind: ConsentKind,
    scope: ErasureScope,
    apply: (eraser: Eraser) => Promise<number>,
  ) {
    assertScope(scope);
    const counts: Record<string, number> = {};
    for (const eraser of this.erasers.filter((e) => e.kind === kind)) {
      counts[eraser.section] = (counts[eraser.section] ?? 0) + (await apply(eraser));
    }
    return counts;
  }
}

/** Rows that pass from a parent whose membership ended to the other one (plan 2.6). */
export interface Handover {
  familyId: string;
  from: string;
  to: string;
  /** Only these rows of the section. */
  ids?: string[];
}

export interface Reassigner {
  kind: ConsentKind;
  /** The same key as the eraser of these rows. */
  section: string;
  reassign(tx: Tx, handover: Handover): Promise<number>;
}

/**
 * Every feature that registers an eraser registers a reassigner too: without one its rows would
 * stay under the consent of someone who is no longer a parent. A test compares the two.
 */
@Injectable()
export class ConsentReassigner {
  private readonly reassigners: Reassigner[] = [];

  register(reassigner: Reassigner): void {
    this.reassigners.push(reassigner);
  }

  sections(): string[] {
    return this.reassigners.map(({ kind, section }) => `${kind}/${section}`);
  }

  async reassign(tx: Tx, kind: ConsentKind, handover: Handover, only?: Condemned) {
    // An empty id would move rows of other families or of the other parent.
    if (!handover.familyId || !handover.from || !handover.to) {
      throw new Error('handover: an id is missing');
    }
    const counts: Record<string, number> = {};
    for (const one of this.reassigners.filter((r) => r.kind === kind)) {
      const rows = only ? { ...handover, ids: only[one.section] ?? [] } : handover;
      counts[one.section] = (counts[one.section] ?? 0) + (await one.reassign(tx, rows));
    }
    return counts;
  }
}
