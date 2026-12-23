import { applyDecorators } from '@nestjs/common';
import { planModeFor } from '@kp/config';
import { type Permission, type PlanFeature, type PlanMode, type PlanRequirement } from '@kp/shared';

export interface PolicyOptions {
  /** Mandatory on routes that change data. */
  plan?: PlanRequirement;
  /** Adds the mode that `featureTiers` of @kp/config asks for, so no route repeats a tier. */
  feature?: PlanFeature;
  /**
   * A read of this section is written to the audit log before the response is sent. GET, or a
   * POST that hands out data.
   */
  audit?: string;
  /** Allergies, medications and blood group: editable for every active child on every plan. */
  safety?: boolean;
  /** Restore and other routes that must reach a child that is waiting for deletion. */
  deletedChild?: boolean;
}

export type Declaration =
  | { type: 'public'; reason: string }
  | { type: 'authenticated'; plan?: 'ANY' }
  | ({ type: 'policy'; permission: Permission } & PolicyOptions)
  | { type: 'webhook'; provider: 'creem' | 'revenuecat'; reason: string };

/** Everything the plan rules have to check for a route. */
export function planModes({ plan, feature }: PolicyOptions): PlanMode[] {
  return [...[plan ?? []].flat(), ...(feature ? [planModeFor(feature)] : [])];
}

export const DECLARATIONS = 'kp:declarations';

const declare = (declaration: Declaration) =>
  applyDecorators((target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
    void target;
    void key;
    const handler = descriptor.value as object;
    const existing = (Reflect.getMetadata(DECLARATIONS, handler) as Declaration[]) ?? [];
    Reflect.defineMetadata(DECLARATIONS, [...existing, declaration], handler);
  });

export const Public = (reason: string) => declare({ type: 'public', reason });
export const Authenticated = (options: { plan?: 'ANY' } = {}) =>
  declare({ type: 'authenticated', ...options });
export const Policy = (permission: Permission, options: PolicyOptions = {}) =>
  declare({ type: 'policy', permission, ...options });
/** The handler verifies the provider's signature over the raw body. */
export const Webhook = (provider: 'creem' | 'revenuecat', reason: string) =>
  declare({ type: 'webhook', provider, reason });
