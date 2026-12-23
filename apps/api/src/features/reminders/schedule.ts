import {
  addToDate,
  localToInstant,
  todayIn,
  windowEnd,
  type PlainDateString,
  type ScheduleItem,
} from '@kp/shared';
import { type ReminderKind, type ReminderStage } from '../../generated/prisma/client.js';

/** A job that runs this much after its moment still counts as on time. */
export const GRACE_MS = 3_600_000;
/** Calendar items get their second reminder this many days before the window ends. */
export const END_LEAD_DAYS = 7;

export interface Recipient {
  timezone: string;
  reminderTime: string;
  preferences: Record<ReminderKind, { enabled: boolean; leadDays: number }>;
}

export interface VisitEvent {
  id: string;
  visitOn: PlainDateString;
  visitTime: string | null;
  nextVisitOn: PlainDateString | null;
  nextVisitTime: string | null;
}

export interface ChildEvents {
  childId: string;
  visits: VisitEvent[];
  /** Calendar items without a mark. */
  items: ScheduleItem[];
}

export interface Reminder {
  /** Unique per recipient: what "already sent" is checked against. */
  occurrence: string;
  kind: ReminderKind;
  childId: string;
  /** The visit date, or the first or last day of the window. */
  date: PlainDateString;
  due: Date;
  /** Nothing is sent from this moment on. */
  deadline: Date;
  doses: { doseKey: string; stage: ReminderStage }[];
}

export const doseMark = (childId: string, doseKey: string, stage: ReminderStage) =>
  `${childId}|${doseKey}|${stage}`;

function visitReminders(child: ChildEvents, recipient: Recipient, now: Date): Reminder[] {
  const { timezone, reminderTime } = recipient;
  const { leadDays } = recipient.preferences.VISIT;
  const at = (date: PlainDateString, time: string) => localToInstant(date, time, timezone);
  const visitDays = new Set(child.visits.map((visit) => visit.visitOn));
  const events = child.visits.flatMap((visit) => [
    { entity: 'visit', id: visit.id, date: visit.visitOn, time: visit.visitTime },
    // A next visit that was also entered as a visit of its own is reminded once.
    ...(visit.nextVisitOn && !visitDays.has(visit.nextVisitOn)
      ? [
          {
            entity: 'next-visit',
            id: visit.id,
            date: visit.nextVisitOn,
            time: visit.nextVisitTime,
          },
        ]
      : []),
  ]);
  return events.flatMap(({ entity, id, date, time }): Reminder[] => {
    const deadline = time ? at(date, time) : at(addToDate(date, { days: 1 }), '00:00');
    if (deadline <= now) return [];
    let due = at(addToDate(date, { days: -leadDays }), reminderTime);
    // No lead and a visit earlier in the day than the reminder time: the day before.
    if (due >= deadline) due = at(addToDate(date, { days: -1 }), reminderTime);
    return [
      {
        occurrence: `${entity}:${id}:${date}:${leadDays}`,
        kind: 'VISIT',
        childId: child.childId,
        date,
        due,
        deadline,
        doses: [],
      },
    ];
  });
}

/**
 * One reminder at the start of a window and one before its end, grouped by child and date.
 * `told` holds what this person was already told about, so a dose that moved to another date
 * with a new calendar is not announced twice.
 */
function calendarReminders(
  child: ChildEvents,
  recipient: Recipient,
  now: Date,
  told: ReadonlySet<string>,
): Reminder[] {
  const { timezone, reminderTime, preferences } = recipient;
  const at = (date: PlainDateString, time = reminderTime) => localToInstant(date, time, timezone);
  const horizon = new Date(now.getTime() - GRACE_MS);
  /** The first reminder time on or after `date` that has not gone by. */
  const nextSlot = (date: PlainDateString) => {
    const today = todayIn(timezone, horizon);
    let day = date > today ? date : today;
    while (at(day) <= horizon) day = addToDate(day, { days: 1 });
    return at(day);
  };

  const groups = new Map<string, Reminder>();
  for (const item of child.items) {
    if (!item.remind || !item.from || !preferences[item.kind].enabled) continue;
    const end = windowEnd({ from: item.from, until: item.until });
    const deadline = at(end, '00:00');
    if (deadline <= now) continue;
    const before = item.until && addToDate(item.until, { days: -END_LEAD_DAYS });
    const endDate = before && before > item.from ? before : null;
    const add = (stage: ReminderStage, date: PlainDateString, due: Date) => {
      if (due >= deadline || told.has(doseMark(child.childId, item.key, stage))) return;
      const prefix = item.kind === 'CHECKUP' ? 'checkups' : 'vaccines';
      const occurrence = `${prefix}:${child.childId}:${date}:${stage}`;
      const group = groups.get(occurrence) ?? {
        occurrence,
        kind: item.kind,
        childId: child.childId,
        date,
        due,
        deadline,
        doses: [],
      };
      if (due < group.due) group.due = due;
      if (deadline > group.deadline) group.deadline = deadline;
      group.doses.push({ doseKey: item.key, stage });
      groups.set(occurrence, group);
    };
    const start = nextSlot(item.from);
    const toldOfEnd = told.has(doseMark(child.childId, item.key, 'END'));
    // Once the second reminder is due, it replaces a first one that never went out.
    if (!toldOfEnd && (!endDate || start < at(endDate))) add('START', item.from, start);
    if (endDate) add('END', addToDate(item.until!, { days: -1 }), nextSlot(endDate));
  }
  return [...groups.values()];
}

/** Everything that still has to reach this person about one child, the past left out. */
export function remindersFor(
  child: ChildEvents,
  recipient: Recipient,
  now: Date,
  told: ReadonlySet<string>,
): Reminder[] {
  return [
    ...(recipient.preferences.VISIT.enabled ? visitReminders(child, recipient, now) : []),
    ...calendarReminders(child, recipient, now, told),
  ].sort((a, b) => a.due.getTime() - b.due.getTime() || a.occurrence.localeCompare(b.occurrence));
}
