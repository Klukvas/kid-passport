import { createValue } from '../../core/store';

/** A tapped notification waiting for the app to be ready and unlocked. */
export const pendingTap = createValue<Record<string, unknown> | null>(null);

/** Set once the person has said "not now" to notifications. */
export const PROMPT_KEY = 'kp.reminders.promptDismissed';
