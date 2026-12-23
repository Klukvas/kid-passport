import { z } from 'zod';
import { ageSchema, CALENDAR_NOTES, CONFIRMATION_REASONS, DOSE_STATES } from '../calendar/index.js';
import {
  calendarCountrySchema,
  calendarVariantSchema,
  idSchema,
  optionalText,
  plainDateSchema,
  requiredLine,
} from './common.js';

/** Records of one child, calendar marks and own entries together. */
export const MAX_VACCINE_RECORDS = 500;
const MAX_BULK = 200;

const doseKey = z
  .string()
  .max(40)
  .regex(/^[A-Z0-9-]+$/, 'invalid');
const calendarId = z
  .string()
  .max(40)
  .regex(/^[A-Z0-9-]+$/, 'invalid');
const doneOn = plainDateSchema.nullable().optional();
const documentId = idSchema.nullable().optional();
const note = optionalText(1000);

/** A mark of a calendar item, or an entry added by hand under its own name. */
export const createVaccineRecordSchema = z
  .strictObject({
    doseKey: doseKey.optional(),
    customName: requiredLine(120).optional(),
    doneOn,
    note,
    documentId,
  })
  .superRefine((value, ctx) => {
    if ((value.doseKey === undefined) === (value.customName === undefined)) {
      const message = value.doseKey === undefined ? 'required' : 'invalid';
      ctx.addIssue({ code: 'custom', path: ['doseKey'], message });
    }
  });

export const updateVaccineRecordSchema = z
  .strictObject({ customName: requiredLine(120), doneOn, note, documentId })
  .partial();

export const bulkVaccineRecordsSchema = z.strictObject({
  doseKeys: z
    .array(doseKey)
    .min(1, 'required')
    .max(MAX_BULK, 'too_long')
    .refine((keys) => new Set(keys).size === keys.length, 'invalid'),
  /** Null or absent: done, date not given. */
  doneOn,
});

export const putVaccinationCalendarSchema = z
  .strictObject({
    country: calendarCountrySchema.nullable(),
    variant: calendarVariantSchema.nullable().optional(),
    /** Only to pin the child to one version; normally absent. */
    version: calendarId.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    for (const path of ['variant', 'version'] as const) {
      const allowed = path === 'variant' ? value.country === 'PL' : value.country !== null;
      if (value[path] && !allowed) {
        ctx.addIssue({ code: 'custom', path: [path], message: 'invalid' });
      }
    }
  });

export const reminderKindSchema = z.enum(['VISIT', 'VACCINATION', 'CHECKUP']);

export const vaccineRecordSchema = z.object({
  id: idSchema,
  kind: reminderKindSchema,
  doseKey: z.string().nullable(),
  customName: z.string().nullable(),
  doneOn: plainDateSchema.nullable(),
  note: z.string().nullable(),
  documentId: idSchema.nullable(),
});
export const vaccineRecordListSchema = z.object({ records: z.array(vaccineRecordSchema) });

const sourceSchema = z.object({ name: z.string(), url: z.string(), version: z.string() });
const calendarInfoSchema = z.object({
  id: z.string(),
  country: calendarCountrySchema,
  validFrom: plainDateSchema,
  validTo: plainDateSchema.nullable(),
  /** In force today in the country. */
  current: z.boolean(),
  variants: z.array(calendarVariantSchema),
  sources: z.array(sourceSchema),
});
export const calendarListSchema = z.object({ calendars: z.array(calendarInfoSchema) });

export const calendarItemSchema = z.object({
  doseKey: z.string(),
  kind: reminderKindSchema,
  disease: z.string(),
  dose: z.number().int().nullable(),
  booster: z.number().int().nullable(),
  from: plainDateSchema.nullable(),
  /** Last day of the window; null for an exact age. */
  to: plainDateSchema.nullable(),
  state: z.enum(DOSE_STATES),
  sexUnspecified: z.boolean(),
  note: z.enum(CALENDAR_NOTES).nullable(),
  needsConfirmation: z.enum(CONFIRMATION_REASONS).nullable(),
  calendarId: z.string(),
  record: vaccineRecordSchema.nullable(),
});

export const vaccinationsSchema = z.object({
  /** Null until a country is chosen for the child. */
  calendar: z
    .object({
      country: calendarCountrySchema,
      variant: calendarVariantSchema,
      /** False: the parent has not chosen; "base" is shown. */
      variantChosen: z.boolean(),
      /** The version in force no longer plans this variant. */
      variantRetired: z.boolean(),
      pinnedVersion: z.string().nullable(),
      current: calendarInfoSchema,
    })
    .nullable(),
  items: z.array(calendarItemSchema),
  /** Entries added by hand and marks of items that are not in the shown calendar. */
  otherRecords: z.array(vaccineRecordSchema),
  /** For information: no dates are computed. */
  recommended: z.array(
    z.object({
      key: z.string(),
      disease: z.string(),
      fromAge: ageSchema.nullable(),
      note: z.enum(CALENDAR_NOTES).nullable(),
    }),
  ),
});

export type VaccineRecord = z.infer<typeof vaccineRecordSchema>;
export type Vaccinations = z.infer<typeof vaccinationsSchema>;
export type CalendarItem = z.infer<typeof calendarItemSchema>;
