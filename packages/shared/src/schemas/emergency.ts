import { z } from 'zod';
import { emergencyCardView, type Role } from '../permissions/matrix.js';
import { bloodGroupSchema, idSchema, instantSchema, phoneSchema, requiredText } from './common.js';

export const CONTACT_RELATIONS = [
  'mother',
  'father',
  'grandmother',
  'grandfather',
  'nanny',
  'other',
] as const;
export const contactRelationSchema = z.enum(CONTACT_RELATIONS);

export const createContactSchema = z.strictObject({
  /** Null or absent: shown for every child of the family. */
  childId: idSchema.nullable().optional(),
  name: requiredText(120),
  relationKey: contactRelationSchema,
  phone: phoneSchema,
  position: z.number().int().min(0).max(1000).optional(),
});
export const updateContactSchema = createContactSchema.partial();

export const contactSchema = z.object({
  id: idSchema,
  childId: idSchema.nullable(),
  name: z.string(),
  relationKey: contactRelationSchema,
  phone: z.string(),
  position: z.number().int(),
});
export const contactListSchema = z.object({ contacts: z.array(contactSchema) });

const cardBase = {
  childId: idSchema,
  firstName: z.string(),
  hasPhoto: z.boolean(),
  allergies: z.array(
    z.strictObject({
      allergen: z.string(),
      reaction: z.string().nullable(),
      action: z.string().nullable(),
    }),
  ),
  contacts: z.array(
    z.strictObject({ name: z.string(), relationKey: contactRelationSchema, phone: z.string() }),
  ),
  updatedAt: instantSchema,
};

const medications = z.array(z.strictObject({ name: z.string(), dosage: z.string().nullable() }));

const reducedCardSchema = z.strictObject({ view: z.literal('reduced'), ...cardBase });
const fullCardSchema = z.strictObject({
  view: z.literal('full'),
  ...cardBase,
  medications,
  bloodGroup: bloodGroupSchema.nullable(),
});

/** What the server serialises with, so a reduced card cannot carry anything extra. */
export function emergencyCardSchemaFor(role: Role) {
  return emergencyCardView(role) === 'full' ? fullCardSchema : reducedCardSchema;
}

/** For clients, which parse whatever their role receives. */
export const emergencyCardSchema = z.discriminatedUnion('view', [
  reducedCardSchema,
  fullCardSchema,
]);

/** Everything the public page may show (plan 2.9): no surname, photo, birth date or doctors. */
export const publicEmergencyCardSchema = z.strictObject({
  firstName: z.string(),
  allergies: cardBase.allergies,
  medications,
  bloodGroup: bloodGroupSchema.nullable(),
  contacts: cardBase.contacts,
  expiresAt: instantSchema,
});

export const LINK_TTLS = ['24h', '30d', '1y'] as const;
export const createEmergencyLinkSchema = z.strictObject({
  ttl: z.enum(LINK_TTLS).default('30d'),
});

export const emergencyLinkSchema = z.object({
  id: idSchema,
  createdAt: instantSchema,
  expiresAt: instantSchema,
  revokedAt: instantSchema.nullable(),
  openCount: z.number().int(),
  lastOpenedAt: instantSchema.nullable(),
});
export const emergencyLinkListSchema = z.object({ links: z.array(emergencyLinkSchema) });
export const emergencyLinkTokenSchema = z.object({ token: z.string(), url: z.url() });
export const createEmergencyLinkResponseSchema = emergencyLinkSchema.extend(
  emergencyLinkTokenSchema.shape,
);

/** `/e/:token` answers with HTML; only its parameters are typed. 128 bits in base64url. */
export const publicEmergencyParamsSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});

export type EmergencyCard = z.infer<typeof emergencyCardSchema>;
export type PublicEmergencyCard = z.infer<typeof publicEmergencyCardSchema>;
export type EmergencyContact = z.infer<typeof contactSchema>;
export type EmergencyLink = z.infer<typeof emergencyLinkSchema>;
