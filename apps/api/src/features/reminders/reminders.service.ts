import { setImmediate } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';
import { planLimits } from '@kp/config';
import {
  addToDate,
  can,
  DEFAULT_LEAD_DAYS,
  isChildWritable,
  todayIn,
  type LOCALES,
  type Permission,
  type ReminderPreference,
  type Role,
} from '@kp/shared';
import { describeError } from '../../core/logging/redact.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import {
  type Child,
  type Membership,
  type ReminderKind,
  type ReminderPreference as ReminderPreferenceRow,
  type User,
  type Visit,
} from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { scheduleOf } from '../vaccinations/vaccinations.service.js';
import {
  doseMark,
  remindersFor,
  type ChildEvents,
  type Recipient,
  type Reminder,
} from './schedule.js';

export const KINDS: readonly ReminderKind[] = ['VISIT', 'VACCINATION', 'CHECKUP'];
const PERMISSION_OF: Record<ReminderKind, Permission> = {
  VISIT: 'visits.read',
  VACCINATION: 'vaccinations.read',
  CHECKUP: 'vaccinations.read',
};
const YIELD_EVERY = 20;
const UPCOMING_DAYS = 60;
/** iOS keeps 64 local notifications. */
const UPCOMING_LIMIT = 60;

export interface Member extends Recipient {
  membershipId: string;
  userId: string;
  locale: (typeof LOCALES)[number];
  role: Role;
}

export interface FamilyEvents {
  members: Member[];
  children: ChildEvents[];
}

const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

type MembershipRow = Membership & { user: User; reminderPrefs: ReminderPreferenceRow[] };
type ChildRow = Child & { visits: Visit[]; vaccineRecords: { doseKey: string | null }[] };

function toMember({ id, userId, role, isOwner, user, reminderPrefs }: MembershipRow): Member {
  return {
    membershipId: id,
    userId,
    role,
    timezone: user.timezone,
    reminderTime: user.reminderTime,
    locale: user.locale,
    preferences: Object.fromEntries(
      KINDS.map((kind) => {
        const stored = reminderPrefs.find((p) => p.kind === kind);
        const allowed = can({ role, isOwner }, PERMISSION_OF[kind]);
        return [
          kind,
          {
            enabled: allowed && (stored?.enabled ?? true),
            leadDays: stored?.leadDays ?? DEFAULT_LEAD_DAYS,
          },
        ];
      }),
    ) as Member['preferences'],
  };
}

function toEvents(child: ChildRow, calendarAllowed: boolean): ChildEvents {
  const marked = new Set(child.vaccineRecords.map((r) => r.doseKey));
  return {
    childId: child.id,
    birthDate: isoDate(child.birthDate)!,
    visits: child.visits.map((visit) => ({
      id: visit.id,
      visitOn: isoDate(visit.visitOn)!,
      visitTime: visit.visitTime,
      nextVisitOn: isoDate(visit.nextVisitOn),
      nextVisitTime: visit.nextVisitTime,
    })),
    items: calendarAllowed ? scheduleOf(child).filter((item) => !marked.has(item.key)) : [],
  };
}

/** One broken record must not cost every other family its reminders. */
function isolated<T>(work: () => T, fallback: T): T {
  try {
    return work();
  } catch (error) {
    captureSignal('reminder_data_broken', { code: describeError(error).split('\n')[0]! });
    return fallback;
  }
}

@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
  ) {}

  /** Members who may receive reminders and the events they can come from, read afresh. */
  async loadFamily(familyId: string, now: Date): Promise<FamilyEvents> {
    const families = await this.loadFamilies([familyId], now);
    return families.get(familyId) ?? { members: [], children: [] };
  }

  /** The same for many families with a fixed number of queries. */
  async loadFamilies(ids: string[], now: Date): Promise<Map<string, FamilyEvents>> {
    // A day of slack for zones ahead of and behind the server.
    const since = new Date(`${addToDate(todayIn('UTC', now), { days: -2 })}T00:00:00Z`);
    const families = await this.prisma.family.findMany({
      where: { id: { in: ids }, status: 'ACTIVE' },
      select: {
        id: true,
        activeChildId: true,
        entitlement: { select: { accessUntil: true } },
        children: { select: { id: true, status: true, createdAt: true } },
      },
    });
    const familyId = { in: families.map((f) => f.id) };
    const memberships = await this.prisma.membership.findMany({
      where: {
        familyId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        user: { purgingAt: null, deletionRequestedAt: null },
      },
      include: { user: true, reminderPrefs: true },
      orderBy: { id: 'asc' },
    });
    const consents = await this.prisma.consent.findMany({
      where: { familyId, kind: 'HEALTH_DATA', withdrawnAt: null },
      select: { familyId: true, userId: true },
    });
    const children = await this.prisma.child.findMany({
      where: { familyId, status: 'ACTIVE' },
      include: {
        visits: { where: { OR: [{ visitOn: { gte: since } }, { nextVisitOn: { gte: since } }] } },
        vaccineRecords: { select: { doseKey: true } },
      },
    });

    const membersOf = groupBy(memberships, (m) => m.familyId);
    const childrenOf = groupBy(children, (c) => c.familyId);
    const parents = new Set(
      memberships.filter((m) => m.role === 'PARENT').map((m) => `${m.familyId}|${m.userId}`),
    );
    // Calendar reminders speak of health records: without any parent's consent there are none.
    const consented = new Set(
      consents.filter((c) => parents.has(`${c.familyId}|${c.userId}`)).map((c) => c.familyId),
    );
    const loaded = new Map<string, FamilyEvents>();
    for (const [i, family] of families.entries()) {
      if (i > 0 && i % YIELD_EVERY === 0) await setImmediate();
      const entitlement = {
        accessUntil: family.entitlement?.accessUntil ?? null,
        now,
        limits: planLimits,
      };
      const writable = (childrenOf.get(family.id) ?? []).filter((child) =>
        isChildWritable(entitlement, family, child.id),
      );
      loaded.set(family.id, {
        members: (membersOf.get(family.id) ?? []).map(toMember),
        children: writable.flatMap((child) =>
          isolated(() => [toEvents(child, consented.has(family.id))], []),
        ),
      });
    }
    return loaded;
  }

  /** Reminders of each member that were not sent yet, up to `days` ahead. */
  async pending(
    requests: { member: Member; data: FamilyEvents }[],
    now: Date,
    days: number,
  ): Promise<Reminder[][]> {
    const userId = { in: requests.map((r) => r.member.userId) };
    const childId = { in: requests.flatMap((r) => r.data.children.map((c) => c.childId)) };
    // FAILED and SKIPPED never reached anyone; SENDING and UNKNOWN may have.
    const reached = { notIn: ['FAILED' as const, 'SKIPPED' as const] };
    const doses = await this.prisma.reminderDeliveryDose.findMany({
      where: { userId, childId, delivery: { status: reached } },
      select: { userId: true, childId: true, doseKey: true, stage: true },
    });
    const toldTo = groupBy(doses, (d) => d.userId);
    const lookahead = addToDate(todayIn('UTC', now), { days: days + 2 });
    const all: Reminder[][] = [];
    for (const [i, { member, data }] of requests.entries()) {
      // The arithmetic is synchronous: let API requests in between.
      if (i > 0 && i % YIELD_EVERY === 0) await setImmediate();
      const told = new Set(
        (toldTo.get(member.userId) ?? []).map((d) => doseMark(d.childId, d.doseKey, d.stage)),
      );
      all.push(
        data.children.flatMap((child) =>
          isolated(() => remindersFor(child, member, now, told, lookahead), []),
        ),
      );
    }
    const sent = await this.prisma.reminderDelivery.findMany({
      where: {
        userId,
        occurrence: { in: all.flat().flatMap((r) => [r.occurrence, ...r.aliases]) },
        status: reached,
      },
      select: { userId: true, occurrence: true },
    });
    const done = new Set(sent.map((d) => `${d.userId}|${d.occurrence}`));
    return all.map((reminders, i) => {
      const { userId: recipient } = requests[i]!.member;
      return reminders
        .filter((r) => ![r.occurrence, ...r.aliases].some((o) => done.has(`${recipient}|${o}`)))
        .sort((a, b) => a.due.getTime() - b.due.getTime());
    });
  }

  async upcoming(familyId: string, userId: string, now = new Date()) {
    const data = await this.loadFamily(familyId, now);
    const member = data.members.find((m) => m.userId === userId);
    if (!member) return [];
    const until = now.getTime() + UPCOMING_DAYS * 86_400_000;
    const [reminders] = await this.pending([{ member, data }], now, UPCOMING_DAYS);
    return reminders!
      .filter((r) => r.due > now && r.due.getTime() <= until)
      .slice(0, UPCOMING_LIMIT)
      .map((r) => ({
        id: r.occurrence,
        kind: r.kind,
        childId: r.childId,
        at: r.due.toISOString(),
        date: r.date,
      }));
  }

  async preferences(membershipId: string, role: Role): Promise<ReminderPreference[]> {
    const rows = await this.prisma.reminderPreference.findMany({ where: { membershipId } });
    return KINDS.filter((kind) => can({ role, isOwner: false }, PERMISSION_OF[kind])).map(
      (kind) => {
        const row = rows.find((r) => r.kind === kind);
        return {
          kind,
          enabled: row?.enabled ?? true,
          leadDays: row?.leadDays ?? DEFAULT_LEAD_DAYS,
        };
      },
    );
  }

  async setPreferences(
    familyId: string,
    userId: string,
    preferences: ReminderPreference[],
  ): Promise<ReminderPreference[]> {
    const { id, role } = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      const membership = await currentMember(tx, familyId, userId, 'reminders.own');
      for (const { kind, enabled, leadDays } of preferences) {
        await tx.reminderPreference.upsert({
          where: { membershipId_kind: { membershipId: membership.id, kind } },
          create: { membershipId: membership.id, kind, enabled, leadDays },
          update: { enabled, leadDays },
        });
      }
      return membership;
    });
    return this.preferences(id, role);
  }
}
