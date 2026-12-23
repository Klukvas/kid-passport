import { type Role } from './matrix.js';

/** `limited`: only part of the section, as described next to it on the invite screen. */
export type SectionAccess = 'edit' | 'view' | 'limited' | 'none';

export const SECTION_IDS = [
  'childProfile',
  'allergies',
  'emergencyCard',
  'emergencyContacts',
  'emergencyLink',
  'medications',
  'medicalRecords',
  'sizes',
  'gifts',
  'activities',
  'familyManagement',
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

const SECTIONS: Record<SectionId, Record<Role, SectionAccess>> = {
  childProfile: { PARENT: 'edit', RELATIVE: 'view', NANNY: 'view' },
  allergies: { PARENT: 'edit', RELATIVE: 'view', NANNY: 'view' },
  emergencyCard: { PARENT: 'view', RELATIVE: 'limited', NANNY: 'view' },
  emergencyContacts: { PARENT: 'edit', RELATIVE: 'view', NANNY: 'view' },
  emergencyLink: { PARENT: 'edit', RELATIVE: 'none', NANNY: 'none' },
  medications: { PARENT: 'edit', RELATIVE: 'none', NANNY: 'limited' },
  medicalRecords: { PARENT: 'edit', RELATIVE: 'none', NANNY: 'none' },
  sizes: { PARENT: 'edit', RELATIVE: 'view', NANNY: 'none' },
  gifts: { PARENT: 'edit', RELATIVE: 'limited', NANNY: 'none' },
  activities: { PARENT: 'edit', RELATIVE: 'none', NANNY: 'view' },
  familyManagement: { PARENT: 'edit', RELATIVE: 'none', NANNY: 'none' },
};

export interface SectionVisibility {
  id: SectionId;
  access: SectionAccess;
}

export function sectionsVisibleTo(role: Role): SectionVisibility[] {
  return SECTION_IDS.map((id) => ({ id, access: SECTIONS[id][role] }));
}
