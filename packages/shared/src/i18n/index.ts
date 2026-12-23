import { en } from './en/index.js';
import { pl } from './pl/index.js';
import { uk } from './uk/index.js';

/** i18next resources: locale, then namespace. The brand name is passed in as `{{brand}}`. */
export const resources = { uk, pl, en };

export type Namespace = keyof typeof uk;
export const NAMESPACES = Object.keys(uk) as Namespace[];
export const DEFAULT_LOCALE = 'uk';
