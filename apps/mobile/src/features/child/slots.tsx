import { type FeatureSlots } from '../../core/slots/types';
import { DataPageSection } from './DataPageSection';

export const slots: FeatureSlots = {
  child: [{ id: 'passport', order: 10, Component: DataPageSection }],
};
