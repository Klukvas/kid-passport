import type { PlanLimits, PlanName } from '@kp/shared';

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

/** Website checkout only. Store prices come from the store; the apps never read these. */
export const webPrices = {
  currency: 'USD',
  month: 399,
  year: 2900,
} as const;
