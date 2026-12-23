import { brand } from '@kp/config';
import { NAMESPACES, resources, type Namespace } from '@kp/shared';
import i18next from 'i18next';
import { type Locale } from './locale';

/** A translator of one language; `t('namespace:key')`, or an unprefixed key for common texts. */
export function translator(locale: Locale) {
  const instance = i18next.createInstance();
  void instance.init({
    resources,
    lng: locale,
    ns: NAMESPACES,
    defaultNS: 'common',
    initAsync: false,
    interpolation: { escapeValue: false, defaultVariables: { brand: brand.name } },
  });
  // The instance is typed loosely: server components do not use the React bindings.
  return instance.getFixedT<['common', ...Namespace[]]>(locale, NAMESPACES as ['common']);
}
