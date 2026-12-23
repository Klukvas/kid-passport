import { type FeatureSlots } from '../../core/slots/types';
import { secureStore } from '../../core/native/secureStore';

export const slots: FeatureSlots = {
  session: [
    {
      id: 'onboarding',
      order: 10,
      hook: {
        // Not through `progress`: it imports the registry that imports this file.
        wipe: () => secureStore.delete('kp.onboarding'),
      },
    },
  ],
};
