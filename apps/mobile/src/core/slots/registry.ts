import { slots as onboarding } from '../../features/onboarding/slots';
import { slots as home } from '../../features/home/slots';
import { slots as child } from '../../features/child/slots';
import { slots as health } from '../../features/health/slots';
import { slots as doctors } from '../../features/doctors/slots';
import { slots as visits } from '../../features/visits/slots';
import { slots as emergency } from '../../features/emergency/slots';
import { slots as settings } from '../../features/settings/slots';
import { slots as vaccinations } from '../../features/vaccinations/slots';
import { slots as reminders } from '../../features/reminders/slots';
import { slots as documents } from '../../features/documents/slots';
import { slots as parse } from '../../features/parse/slots';
import { slots as members } from '../../features/members/slots';
import { slots as invites } from '../../features/invites/slots';
import { slots as ownership } from '../../features/ownership/slots';
import { slots as audit } from '../../features/audit/slots';
import { slots as sizes } from '../../features/sizes/slots';
import { slots as gifts } from '../../features/gifts/slots';
import { slots as activities } from '../../features/activities/slots';
import { slots as billing } from '../../features/billing/slots';
import { slots as exports } from '../../features/exports/slots';
import { slots as deletion } from '../../features/deletion/slots';
import { slots as passkeys } from '../../features/passkeys/slots';
import { collectSlots } from './collect';
import { type FeatureSlots } from './types';

const features: FeatureSlots[] = [
  onboarding,
  home,
  child,
  health,
  doctors,
  visits,
  emergency,
  settings,
  vaccinations,
  reminders,
  documents,
  parse,
  members,
  invites,
  ownership,
  audit,
  sizes,
  gifts,
  activities,
  billing,
  exports,
  deletion,
  passkeys,
];

export const slotsFor = <K extends keyof FeatureSlots>(point: K) => collectSlots(features, point);
