import { type FeatureSlots } from '../../core/slots/types';
import { AllergiesRow, HealthRow } from './sections';

export const slots: FeatureSlots = {
  child: [
    { id: 'allergies', order: 30, Component: AllergiesRow },
    { id: 'health', order: 35, Component: HealthRow },
  ],
};
