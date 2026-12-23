import { type Role } from '@kp/shared';
import { type ComponentType } from 'react';
import { type SessionHook } from '../session/hooks';

export interface FamilyContext {
  familyId: string;
  role: Role;
}

export type ChildContext = FamilyContext & { childId: string };

export type OnboardingStep = 'child' | 'allergies' | 'vaccinations' | 'doctors' | 'invite';

export interface Slot<P> {
  id: string;
  /** Lower comes first. */
  order: number;
  Component: ComponentType<P>;
}

/** What a feature may plug into shared screens. A feature edits only its own `slots.tsx`. */
export interface FeatureSlots {
  home?: Slot<FamilyContext>[];
  calendar?: Slot<FamilyContext>[];
  /** Not a component: what to do on sign-in, sign-out and wipe. */
  session?: { id: string; order: number; hook: SessionHook }[];
  child?: Slot<ChildContext>[];
  onboarding?: (Slot<ChildContext> & { step: OnboardingStep })[];
  settings?: Slot<object>[];
  /** Under the empty home of somebody without a family yet. */
  homeEmpty?: Slot<object>[];
  documentPicker?: Slot<FamilyContext & { onPick: (documentId: string) => void }>[];
}
