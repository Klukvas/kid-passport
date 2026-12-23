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
} & ({ all: true; consentUserId?: never } | { consentUserId: string; all?: never });

export interface Eraser {
  kind: ConsentKind;
  /** Key in the counts shown before withdrawal. */
  section: string;
  count(db: Db, scope: ErasureScope): Promise<number>;
  erase(tx: Tx, scope: ErasureScope): Promise<number>;
}

@Injectable()
export class ConsentEraser {
  private readonly erasers: Eraser[] = [];

  register(eraser: Eraser): void {
    this.erasers.push(eraser);
  }

  count(db: Db, kind: ConsentKind, scope: ErasureScope) {
    return this.collect(kind, scope, (eraser) => eraser.count(db, scope));
  }

  erase(tx: Tx, kind: ConsentKind, scope: ErasureScope) {
    return this.collect(kind, scope, (eraser) => eraser.erase(tx, scope));
  }

  private async collect(
    kind: ConsentKind,
    scope: ErasureScope,
    apply: (eraser: Eraser) => Promise<number>,
  ) {
    // A user id that turned out undefined must never widen the erasure to the whole family.
    if (scope.all !== true && !scope.consentUserId) throw new Error('erasure scope is missing');
    const counts: Record<string, number> = {};
    for (const eraser of this.erasers.filter((e) => e.kind === kind)) {
      counts[eraser.section] = (counts[eraser.section] ?? 0) + (await apply(eraser));
    }
    return counts;
  }
}
