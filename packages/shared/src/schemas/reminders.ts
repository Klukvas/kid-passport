import { z } from 'zod';
import { idSchema, instantSchema, plainDateSchema } from './common.js';
import { reminderKindSchema } from './vaccinations.js';

export const DEFAULT_LEAD_DAYS = 1;

export const reminderPreferenceSchema = z.strictObject({
  kind: reminderKindSchema,
  enabled: z.boolean(),
  /** Days before a visit. Calendar items are reminded at the window and ignore it. */
  leadDays: z.number().int().min(0).max(30),
});

export const putReminderPreferencesSchema = z.strictObject({
  preferences: z
    .array(reminderPreferenceSchema)
    .min(1, 'required')
    .max(3)
    .refine((list) => new Set(list.map((p) => p.kind)).size === list.length, 'invalid'),
});

/** Only the kinds the caller's role may see. */
export const reminderPreferencesSchema = z.object({
  preferences: z.array(reminderPreferenceSchema),
});

export const upcomingRemindersSchema = z.object({
  reminders: z.array(
    z.object({
      /**
       * The id of a local notification. It changes with the doses it covers, so a device replaces
       * its whole set instead of adding to it.
       */
      id: z.string(),
      kind: reminderKindSchema,
      childId: idSchema,
      at: instantSchema,
      /** The date of the visit, or the first or last day of the window. */
      date: plainDateSchema,
    }),
  ),
});

export type ReminderPreference = z.infer<typeof reminderPreferenceSchema>;
export type UpcomingReminders = z.infer<typeof upcomingRemindersSchema>;
