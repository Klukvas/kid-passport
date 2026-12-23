import type { PlanFeature, PlanLimits, PlanMode, PlanName } from '@kp/shared';

const GIB = 1024 ** 3;

export const planLimits: Record<PlanName, PlanLimits> = {
  free: {
    activeChildren: 1,
    documents: 10,
    storageBytes: 5 * GIB,
    parsesPerMonth: 0,
    parents: 2,
  },
  family: {
    activeChildren: null,
    documents: null,
    storageBytes: 5 * GIB,
    parsesPerMonth: 30,
    parents: 2,
  },
};

/** The plan each feature needs (plan section 9, row 11 for activities). */
export const featureTiers: Record<PlanFeature, PlanName> = {
  sizes: 'family',
  gifts: 'family',
  activities: 'family',
  documentParsing: 'family',
  pdfSummary: 'family',
  relativeAccess: 'family',
  nannyAccess: 'family',
};

/** What a route of the feature declares. */
export const planModeFor = (feature: PlanFeature): PlanMode =>
  featureTiers[feature] === 'family' ? 'FAM' : 'ANY';
