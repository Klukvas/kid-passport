import { describe, expect, it } from 'vitest';
import {
  PERMISSION_NAMES,
  ROLES,
  SECTION_IDS,
  can,
  emergencyCardView,
  sectionsVisibleTo,
  type Permission,
} from '../src/index.js';

// Columns: owner (a parent), second parent, relative, nanny.
const EXPECTED: Record<Permission, string> = {
  'family.read': 'yyyy',
  'family.write': 'yy--',
  'family.leave': '-yyy',
  'family.delete': 'y---',
  'family.activeChild': 'y---',
  'consents.manage': 'yy--',
  'child.read': 'yyyy',
  'child.write': 'yy--',
  'child.delete': 'yy--',
  'allergies.read': 'yyyy',
  'allergies.write': 'yy--',
  'health.read': 'yy--',
  'health.write': 'yy--',
  'doctors.read': 'yy--',
  'doctors.write': 'yy--',
  'visits.read': 'yy--',
  'visits.write': 'yy--',
  'contacts.read': 'yyyy',
  'contacts.write': 'yy--',
  'emergencyCard.read': 'yyyy',
  'emergencyLink.manage': 'yy--',
  'vaccinations.read': 'yy--',
  'vaccinations.write': 'yy--',
  'reminders.own': 'yyyy',
  'documents.read': 'yy--',
  'documents.write': 'yy--',
  'documents.parse': 'yy--',
  'sizes.read': 'yyy-',
  'sizes.write': 'yy--',
  'gifts.read': 'yyy-',
  'gifts.write': 'yy--',
  'gifts.reserve': 'yyy-',
  'activities.read': 'yy-y',
  'activities.write': 'yy--',
  'members.read': 'yy--',
  'members.manage': 'yy--',
  'members.removeParent': 'y---',
  'ownership.manage': 'yy--',
  'ownership.transferDirect': 'y---',
  'audit.read': 'yy--',
  'billing.manage': 'yy--',
  'export.manage': 'yy--',
};

const SUBJECTS = [
  { role: 'PARENT', isOwner: true },
  { role: 'PARENT', isOwner: false },
  { role: 'RELATIVE', isOwner: false },
  { role: 'NANNY', isOwner: false },
] as const;

describe('permission matrix', () => {
  it('matches the table for every permission and subject', () => {
    const actual = Object.fromEntries(
      PERMISSION_NAMES.map((permission) => [
        permission,
        SUBJECTS.map((subject) => (can(subject, permission) ? 'y' : '-')).join(''),
      ]),
    );
    expect(actual).toEqual(EXPECTED);
  });

  it('gives relatives the reduced emergency card', () => {
    expect(ROLES.map(emergencyCardView)).toEqual(['full', 'reduced', 'full']);
  });

  it('lists every section for every role on the invite screen', () => {
    for (const role of ROLES) {
      expect(sectionsVisibleTo(role).map((s) => s.id)).toEqual([...SECTION_IDS]);
    }
  });

  it('never shows a section that the matrix withholds', () => {
    const readPermission = {
      childProfile: 'child.read',
      allergies: 'allergies.read',
      emergencyCard: 'emergencyCard.read',
      emergencyContacts: 'contacts.read',
      emergencyLink: 'emergencyLink.manage',
      medicalRecords: 'documents.read',
      sizes: 'sizes.read',
      gifts: 'gifts.read',
      activities: 'activities.read',
      familyManagement: 'members.read',
    } as const satisfies Record<string, Permission>;
    for (const role of ROLES) {
      for (const { id, access } of sectionsVisibleTo(role)) {
        if (id === 'medications') continue;
        expect(access !== 'none', `${role} ${id}`).toBe(
          can({ role, isOwner: false }, readPermission[id]),
        );
      }
    }
  });
});
