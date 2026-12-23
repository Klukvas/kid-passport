export const ROLES = ['PARENT', 'RELATIVE', 'NANNY'] as const;
export type Role = (typeof ROLES)[number];

type Grant = readonly Role[];

const parent: Grant = ['PARENT'];
const everyone: Grant = ['PARENT', 'RELATIVE', 'NANNY'];
const parentNanny: Grant = ['PARENT', 'NANNY'];
const parentRelative: Grant = ['PARENT', 'RELATIVE'];

/** The only source of role rights: the server, the app and the invite screen all read it. */
export const PERMISSIONS = {
  'family.read': everyone,
  'family.write': parent,
  'family.leave': everyone,
  'family.delete': parent,
  'family.activeChild': parent,
  'consents.manage': parent,
  'child.read': everyone,
  'child.write': parent,
  'child.delete': parent,
  'allergies.read': everyone,
  'allergies.write': parent,
  'health.read': parent,
  'health.write': parent,
  'doctors.read': parent,
  'doctors.write': parent,
  'visits.read': parent,
  'visits.write': parent,
  'contacts.read': everyone,
  'contacts.write': parent,
  'emergencyCard.read': everyone,
  'emergencyLink.manage': parent,
  'vaccinations.read': parent,
  'vaccinations.write': parent,
  'reminders.own': everyone,
  'documents.read': parent,
  'documents.write': parent,
  'documents.parse': parent,
  'sizes.read': parentRelative,
  'sizes.write': parent,
  'gifts.read': parentRelative,
  'gifts.write': parent,
  'gifts.reserve': parentRelative,
  'activities.read': parentNanny,
  'activities.write': parent,
  'members.read': parent,
  'members.manage': parent,
  'members.removeParent': parent,
  'ownership.manage': parent,
  'ownership.transferDirect': parent,
  'audit.read': parent,
  'billing.manage': parent,
  'export.manage': parent,
} as const satisfies Record<string, Grant>;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_NAMES = Object.keys(PERMISSIONS) as Permission[];

const OWNER_ONLY: ReadonlySet<Permission> = new Set([
  'family.delete',
  'family.activeChild',
  'members.removeParent',
  'ownership.transferDirect',
]);
const NOT_FOR_OWNER: ReadonlySet<Permission> = new Set(['family.leave']);

export interface Subject {
  role: Role;
  isOwner: boolean;
}

export function can({ role, isOwner }: Subject, permission: Permission): boolean {
  if (OWNER_ONLY.has(permission) && !isOwner) return false;
  if (NOT_FOR_OWNER.has(permission) && isOwner) return false;
  return (PERMISSIONS[permission] as Grant).includes(role);
}

export type EmergencyCardView = 'full' | 'reduced';

/** Relatives see neither medications nor the blood group. */
export function emergencyCardView(role: Role): EmergencyCardView {
  return role === 'RELATIVE' ? 'reduced' : 'full';
}
