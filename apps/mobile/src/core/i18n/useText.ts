import { NAMESPACES, type Namespace } from '@kp/shared';
import { useTranslation } from 'react-i18next';

const ALL = NAMESPACES as ['common', ...Namespace[]];

/** Unprefixed keys read common texts; other namespaces are written as a prefix. */
export const useText = () => useTranslation(ALL);
