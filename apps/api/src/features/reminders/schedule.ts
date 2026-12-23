import { createHash } from 'node:crypto';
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
  birthDate: PlainDateString;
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
  /** Other occurrences that stand for the same event. */
  aliases: string[];
  /** Nothing is sent from this moment on. */
  deadline: Date;
  doses: { doseKey: string; stage: ReminderStage }[];
  /** What the dates of calendar items were counted from; null for visits. */
  birthDate: PlainDateString | null;
}

/** Zone arithmetic is the costly part of planning, and families share dates and zones. */
const instants = new Map<string, number>();
const INSTANTS_KEPT = 50_000;

function instantOf(date: PlainDateString, time: string, timezone: string): Date {
  const key = `${date}|${time}|${timezone}`;
  let value = instants.get(key);
  if (value === undefined) {
    if (instants.size >= INSTANTS_KEPT) instants.clear();
    value = localToInstant(date, time, timezone).getTime();
    instants.set(key, value);
  }
  return new Date(value);
}

const horizon = (now: Date) => new Date(now.getTime() - GRACE_MS);

export const doseMark = (childId: string, doseKey: string, stage: ReminderStage) =>
  `${childId}|${doseKey}|${stage}`;

const digest = (keys: string[]) =>
  createHash('sha256').update(keys.sort().join('|')).digest('hex').slice(0, 16);

function visitReminders(child: ChildEvents, recipient: Recipient, now: Date): Reminder[] {
  const { timezone, reminderTime } = recipient;
  const { leadDays } = recipient.preferences.VISIT;
  const at = (date: PlainDateString, time: string) => instantOf(date, time, timezone);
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
    // A visit that was announced as the next visit of an earlier one is the same event.
    const aliases =
      entity === 'visit'
        ? child.visits
            .filter((other) => other.nextVisitOn === date)
            .map((other) => `next-visit:${other.id}:${date}`)
        : [];
    return [
      {
        // Without the lead: changing the preference must not announce a visit twice.
        occurrence: `${entity}:${id}:${date}`,
        aliases,
        kind: 'VISIT',
        childId: child.childId,
        date,
        due,
        deadline,
        doses: [],
        birthDate: null,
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
  lookahead: PlainDateString,
): Reminder[] {
  const { timezone, reminderTime, preferences } = recipient;
  const past = todayIn(timezone, horizon(now));
  const at = (date: PlainDateString, time = reminderTime) => instantOf(date, time, timezone);
  /** The first reminder time on or after `date` that has not gone by. */
  const nextSlot = (date: PlainDateString) => {
    let day = date > past ? date : past;
    while (at(day) <= horizon(now)) day = addToDate(day, { days: 1 });
    return at(day);
  };

  const groups = new Map<string, Reminder>();
  for (const item of child.items) {
    if (!item.remind || !item.from || !preferences[item.kind].enabled) continue;
    // Shown in the list, but a notification would guess the sex.
    if (item.sexUnspecified) continue;
    const end = windowEnd({ from: item.from, until: item.until });
    // Cheap comparisons first: zone arithmetic for every item of every child adds up.
    if (item.from > lookahead || end < past) continue;
    const deadline = at(end, '00:00');
    if (deadline <= now) continue;
    const before = item.until && addToDate(item.until, { days: -END_LEAD_DAYS });
    const endDate = before && before > item.from ? before : null;
    const add = (stage: ReminderStage, date: PlainDateString, due: Date) => {
      if (due >= deadline || told.has(doseMark(child.childId, item.key, stage))) return;
      const occurrence = `calendar:${child.childId}:${date}:${stage}`;
      const group = groups.get(occurrence) ?? {
        occurrence,
        kind: item.kind,
        childId: child.childId,
        date,
        due,
        deadline,
        aliases: [],
        doses: [],
        birthDate: child.birthDate,
      };
      // One visit to the doctor covers both; the name goes to the vaccines.
      if (item.kind === 'VACCINATION') group.kind = item.kind;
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
  // Named after what it announces: doses that join a date later, by a setting or the child's sex,
  // make a notification of their own, and those already told about are not in the group.
  return [...groups.values()].map((group) => ({
    ...group,
    occurrence: `${group.occurrence}:${digest(group.doses.map((d) => d.doseKey))}`,
  }));
}

/**
 * Everything that still has to reach this person about one child, the past left out. Calendar
 * windows that open after `lookahead` are not looked at.
 */
export function remindersFor(
  child: ChildEvents,
  recipient: Recipient,
  now: Date,
  told: ReadonlySet<string>,
  lookahead: PlainDateString,
): Reminder[] {
  return [
    ...(recipient.preferences.VISIT.enabled ? visitReminders(child, recipient, now) : []),
    ...calendarReminders(child, recipient, now, told, lookahead),
  ].sort((a, b) => a.due.getTime() - b.due.getTime() || a.occurrence.localeCompare(b.occurrence));
}
