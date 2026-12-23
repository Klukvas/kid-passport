import { upcomingRemindersSchema, type UpcomingReminders } from '@kp/shared';
import { ApiError } from '../../core/api/errors';
import { currentLocale } from '../../core/i18n';
import i18n from '../../core/i18n';
import { notifications } from '../../core/native/notifications';
import { secureStore } from '../../core/native/secureStore';
import { api, session } from '../../core/services';
import { currentDelivery, registerDevice } from './device';

/** Which reminders were planned and when, to tell those that have fired since. */
export const PLANNED_KEY = 'kp.reminders.planned';

type Planned = Record<string, number>;

/** Short, because the keychain takes small values only. */
function digest(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/**
 * What a reminder speaks of. The id of a calendar reminder ends in a mark of the doses it covers
 * and changes with them, so that part is left out of what is remembered.
 */
const occasion = (id: string) =>
  id.startsWith('calendar:') ? id.slice(0, id.lastIndexOf(':')) : id;

export interface Plan {
  schedule: UpcomingReminders['reminders'];
  planned: Planned;
}

/**
 * The server cannot know that a local notification has fired, so it keeps offering an open
 * window for the next day. Once is enough: what has fired here is not planned again.
 */
export function planFrom(
  reminders: UpcomingReminders['reminders'],
  before: Planned,
  now: number,
): Plan {
  const planned: Planned = {};
  const schedule = reminders.filter((reminder) => {
    const key = digest(occasion(reminder.id));
    const fired = before[key] !== undefined && before[key] * 60_000 <= now;
    const at = Date.parse(reminder.at);
    planned[key] = fired ? before[key]! : Math.floor(at / 60_000);
    return !fired && at > now;
  });
  return { schedule, planned };
}

async function readPlanned(): Promise<Planned> {
  try {
    return JSON.parse((await secureStore.get(PLANNED_KEY)) ?? '{}') as Planned;
  } catch {
    return {};
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Grows on cancel: a plan asked for before must not put notifications back. */
let epoch = 0;

function serial(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task, task).catch(() => undefined);
  queue = run;
  return run;
}

async function plan(familyId: string, asked: number): Promise<void> {
  const generation = session.generation();
  const stale = () => asked !== epoch || generation !== session.generation();
  if (stale() || session.state().status !== 'signedIn') return;
  let delivery = currentDelivery();
  if (delivery === 'unknown') delivery = await registerDevice();
  if (delivery !== 'local' || (await notifications.permission()) !== 'granted') {
    if (!stale()) await notifications.cancelAll();
    return;
  }
  let reminders: UpcomingReminders['reminders'];
  try {
    ({ reminders } = await api.request(`/families/${familyId}/reminders/upcoming`, {
      schema: upcomingRemindersSchema,
    }));
  } catch (error) {
    // No right to them any more: they must not fire. Anything else keeps what is planned.
    const lost = error instanceof ApiError && ['FORBIDDEN', 'NOT_FOUND'].includes(error.code);
    if (lost && !stale()) await notifications.cancelAll();
    return;
  }
  const next = planFrom(reminders, await readPlanned(), Date.now());
  if (stale()) return;
  await notifications.cancelAll();
  const { title, body } = i18n.getResourceBundle(currentLocale(), 'reminders').push as {
    title: string;
    body: string;
  };
  for (const { at, childId, kind } of next.schedule) {
    if (stale()) return;
    await notifications.scheduleLocal(title, body, new Date(at), {
      type: 'reminder',
      familyId,
      childId,
      kind,
    });
  }
  await secureStore.set(PLANNED_KEY, JSON.stringify(next.planned));
}

/**
 * Replaces the local notifications, always as a whole set: ids are not stable enough to add or
 * remove one by one. Safe to call often.
 */
export function planReminders(familyId: string): Promise<void> {
  const asked = epoch;
  return serial(() => plan(familyId, asked));
}

export function cancelReminders(): Promise<void> {
  epoch += 1;
  return serial(() => notifications.cancelAll());
}
