import { type FeatureSlots } from '../../core/slots/types';
import { reminderSession } from './session';

export const slots: FeatureSlots = {
  session: [{ id: 'reminders', order: 30, hook: reminderSession }],
};
