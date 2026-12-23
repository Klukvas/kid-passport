import { type ErrorCode } from '../errors/index.js';

export type PlanName = 'free' | 'family';

/** Features whose tier is configured; reading what already exists is never gated. */
export type PlanFeature =
  | 'sizes'
  | 'gifts'
  | 'activities'
  | 'documentParsing'
  | 'pdfSummary'
  | 'relativeAccess'
  | 'nannyAccess';

export interface PlanLimits {
  /** null = unlimited. */
  activeChildren: number | null;
  documents: number | null;
  storageBytes: number;
  parsesPerMonth: number;
  parents: number;
}

/**
 * Caps on the rows that one child or one family may hold, so that lists stay usable and a
 * mistake or an abuse cannot grow them without end. The key is the field of the refusal.
 */
export const ROW_LIMITS = {
  /** Per child. */
  allergies: 100,
  medications: 100,
  conditions: 100,
  visits: 2000,
  /** Per child; revoked and expired links do not count. */
  activeEmergencyLinks: 20,
  /** Per family. */
  doctors: 200,
  emergencyContacts: 50,
} as const;

/**
 * What a mutating route declares. `ANY`: every plan; `RW`: the child must be writable;
 * `FAM`: the family plan is needed. Routes that need both declare `['FAM', 'RW']`.
 */
export type PlanMode = 'ANY' | 'RW' | 'FAM';
export type PlanRequirement = PlanMode | readonly PlanMode[];

export type ChildState = 'ACTIVE' | 'ARCHIVED' | 'DELETION_PENDING' | 'PURGING';

export interface Entitlement {
  accessUntil: Date | null;
  now: Date;
  limits: Record<PlanName, PlanLimits>;
}

export interface FamilyState {
  /** The owner's choice; null or a non-active child falls back to the first created active one. */
  activeChildId: string | null;
  /** When the choice last changed; a deleted choice keeps the slot until it may change again. */
  activeChildChangedAt?: Date | null;
  children: readonly { id: string; status: ChildState; createdAt: Date }[];
}

export type Quota =
  | { kind: 'children'; activeCount: number }
  | { kind: 'documents'; count: number; usedBytes: number; addedBytes: number }
  /** `rank`: zero-based position of the document by creation date within the family. */
  | { kind: 'documentEdit'; rank: number }
  | { kind: 'parse'; usedThisMonth: number }
  | { kind: 'parents'; count: number };

export interface Resource {
  operation: 'read' | 'create' | 'update' | 'delete';
  plan: PlanRequirement;
  childId?: string;
  /**
   * Allergies, medications and blood group feed the emergency card: no plan makes them read-only.
   * The child must still be active.
   */
  safety?: boolean;
  quota?: Quota;
}

export type AccessDenial = Extract<
  ErrorCode,
  'PLAN_REQUIRED' | 'PLAN_LIMIT' | 'CHILD_READ_ONLY' | 'PARENT_LIMIT' | 'NOT_FOUND'
>;
export type AccessDecision = { allowed: true } | { allowed: false; code: AccessDenial };

export function planOf({ accessUntil, now }: Pick<Entitlement, 'accessUntil' | 'now'>): PlanName {
  return accessUntil !== null && accessUntil.getTime() > now.getTime() ? 'family' : 'free';
}

/** The first switch is free, then one in 30 days (plan 3.3). */
const SWITCH_EVERY_MS = 30 * 86_400_000;

export function canSwitchActiveChild(changedAt: Date | null | undefined, now: Date): boolean {
  return !changedAt || changedAt.getTime() + SWITCH_EVERY_MS <= now.getTime();
}

export function effectiveActiveChildId(family: FamilyState, now = new Date()): string | null {
  const active = family.children.filter((child) => child.status === 'ACTIVE');
  if (active.some((child) => child.id === family.activeChildId)) return family.activeChildId;
  const chosen = family.children.find((child) => child.id === family.activeChildId);
  // Deleting the active child must not free the slot for another one.
  if (
    chosen?.status === 'DELETION_PENDING' &&
    !canSwitchActiveChild(family.activeChildChangedAt, now)
  ) {
    return null;
  }
  const [first] = active.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  return first?.id ?? null;
}

export function isChildWritable(
  entitlement: Entitlement,
  family: FamilyState,
  childId: string,
): boolean {
  if (family.children.find((c) => c.id === childId)?.status !== 'ACTIVE') return false;
  return (
    planOf(entitlement) === 'family' || effectiveActiveChildId(family, entitlement.now) === childId
  );
}

const allow: AccessDecision = { allowed: true };
const deny = (code: AccessDenial): AccessDecision => ({ allowed: false, code });

function checkQuota(quota: Quota, limits: PlanLimits): AccessDecision {
  switch (quota.kind) {
    case 'children':
      return limits.activeChildren === null || quota.activeCount < limits.activeChildren
        ? allow
        : deny('PLAN_LIMIT');
    case 'documents':
      return (limits.documents === null || quota.count < limits.documents) &&
        quota.usedBytes + quota.addedBytes <= limits.storageBytes
        ? allow
        : deny('PLAN_LIMIT');
    case 'documentEdit':
      return limits.documents === null || quota.rank < limits.documents
        ? allow
        : deny('PLAN_LIMIT');
    case 'parse':
      return quota.usedThisMonth < limits.parsesPerMonth ? allow : deny('PLAN_LIMIT');
    case 'parents':
      return quota.count < limits.parents ? allow : deny('PARENT_LIMIT');
  }
}

/**
 * Plan restrictions only; role rights are checked separately. Reading what already exists and
 * deleting are never restricted by the plan.
 */
export function resolveAccess(
  entitlement: Entitlement,
  family: FamilyState,
  resource: Resource,
): AccessDecision {
  if (resource.operation === 'read' || resource.operation === 'delete') return allow;

  const modes: readonly PlanMode[] =
    typeof resource.plan === 'string' ? [resource.plan] : resource.plan;
  const plan = planOf(entitlement);
  if (modes.includes('FAM') && plan !== 'family') return deny('PLAN_REQUIRED');

  if (modes.includes('RW') || resource.safety) {
    const child = family.children.find((c) => c.id === resource.childId);
    if (!child) return deny('NOT_FOUND');
    const writable = resource.safety
      ? child.status === 'ACTIVE'
      : isChildWritable(entitlement, family, child.id);
    if (!writable) return deny('CHILD_READ_ONLY');
  }

  return resource.quota ? checkQuota(resource.quota, entitlement.limits[plan]) : allow;
}
