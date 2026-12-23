import { z } from 'zod';
import { secureStore } from '../../core/native/secureStore';
import { slotsFor } from '../../core/slots/registry';
import { type OnboardingStep } from '../../core/slots/types';
import { createValue } from '../../core/store';

const KEY = 'kp.onboarding';

const schema = z.object({
  userId: z.string(),
  familyId: z.string(),
  childId: z.string(),
  step: z.enum(['allergies', 'vaccinations', 'doctors', 'invite']),
});
export type Progress = z.infer<typeof schema>;

export const progress = createValue<Progress | null>(null);
/** The unfinished step is offered once per run of the app, so that going home stays possible. */
let resumed = false;

export async function saveProgress(next: Progress): Promise<void> {
  resumed = true;
  progress.set(next);
  await secureStore.set(KEY, JSON.stringify(next));
}

export async function clearProgress(): Promise<void> {
  progress.set(null);
  await secureStore.delete(KEY);
}

/** The step to go back to after a restart, or null. */
export async function takeResume(userId: string): Promise<Progress | null> {
  if (resumed) return null;
  resumed = true;
  const raw = await secureStore.get(KEY);
  if (!raw) return null;
  let stored: Progress;
  try {
    stored = schema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
  if (stored.userId !== userId) return null;
  progress.set(stored);
  return stored;
}

/** A wiped device starts over; also lets a test stand for a restart. */
export function forgetResume(): void {
  resumed = false;
  progress.set(null);
}

/** Vaccinations and invitations appear once their features plug a slot in. */
export function onboardingSteps(): OnboardingStep[] {
  const plugged = new Set(slotsFor('onboarding').map((slot) => slot.step));
  const all: OnboardingStep[] = ['child', 'allergies', 'vaccinations', 'doctors', 'invite'];
  return all.filter((step) => (step !== 'vaccinations' && step !== 'invite') || plugged.has(step));
}

export function stepAfter(step: OnboardingStep): OnboardingStep | null {
  const steps = onboardingSteps();
  return steps[steps.indexOf(step) + 1] ?? null;
}
