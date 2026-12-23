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
import { PlanService } from '../../core/authz/plan.service.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type ReminderKind } from '../../generated/prisma/client.js';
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

@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
  ) {}

  /** Members who may receive reminders and the events they can come from, read afresh. */
  async loadFamily(familyId: string, now: Date): Promise<FamilyEvents> {
    const empty = { members: [], children: [] };
    const family = await this.prisma.family.findFirst({
      where: { id: familyId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!family) return empty;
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
    const members = memberships.map(
      ({ id, userId, role, isOwner, user, reminderPrefs }): Member => ({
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
      }),
    );

    // Calendar reminders speak of health records: without any parent's consent there are none.
    const consented = await this.prisma.consent.count({
      where: {
        familyId,
        kind: 'HEALTH_DATA',
        withdrawnAt: null,
        userId: { in: memberships.filter((m) => m.role === 'PARENT').map((m) => m.userId) },
      },
    });
    const plan = await this.plans.load(familyId);
    const entitlement = { ...plan.entitlement, now, limits: planLimits };
    // A day of slack for zones ahead of and behind the server.
    const since = new Date(`${addToDate(todayIn('UTC', now), { days: -2 })}T00:00:00Z`);
    const rows = await this.prisma.child.findMany({
      where: { familyId, status: 'ACTIVE' },
      include: {
        visits: { where: { OR: [{ visitOn: { gte: since } }, { nextVisitOn: { gte: since } }] } },
        vaccineRecords: { select: { doseKey: true } },
      },
    });
    const children = rows
      .filter((child) => isChildWritable(entitlement, plan.family, child.id))
      .map((child): ChildEvents => {
        const marked = new Set(child.vaccineRecords.map((r) => r.doseKey));
        return {
          childId: child.id,
          visits: child.visits.map((visit) => ({
            id: visit.id,
            visitOn: isoDate(visit.visitOn)!,
            visitTime: visit.visitTime,
            nextVisitOn: isoDate(visit.nextVisitOn),
            nextVisitTime: visit.nextVisitTime,
          })),
          items: consented ? scheduleOf(child).filter((item) => !marked.has(item.key)) : [],
        };
      });
    return { members, children };
  }

  /** Reminders of one member that were not sent yet. */
  async pending(member: Member, data: FamilyEvents, now: Date): Promise<Reminder[]> {
    const childIds = data.children.map((child) => child.childId);
    // FAILED and SKIPPED never reached anyone; SENDING and UNKNOWN may have.
    const reached = { notIn: ['FAILED' as const, 'SKIPPED' as const] };
    const doses = await this.prisma.reminderDeliveryDose.findMany({
      where: { userId: member.userId, childId: { in: childIds }, delivery: { status: reached } },
      select: { childId: true, doseKey: true, stage: true },
    });
    const told = new Set(doses.map((d) => doseMark(d.childId, d.doseKey, d.stage)));
    const all = data.children.flatMap((child) => remindersFor(child, member, now, told));
    const sent = await this.prisma.reminderDelivery.findMany({
      where: {
        userId: member.userId,
        occurrence: { in: all.map((r) => r.occurrence) },
        status: reached,
      },
      select: { occurrence: true },
    });
    const done = new Set(sent.map((d) => d.occurrence));
    return all
      .filter((r) => !done.has(r.occurrence))
      .sort((a, b) => a.due.getTime() - b.due.getTime());
  }

  async upcoming(familyId: string, userId: string, now = new Date()) {
    const data = await this.loadFamily(familyId, now);
    const member = data.members.find((m) => m.userId === userId);
    if (!member) return [];
    const until = now.getTime() + UPCOMING_DAYS * 86_400_000;
    return (await this.pending(member, data, now))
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
