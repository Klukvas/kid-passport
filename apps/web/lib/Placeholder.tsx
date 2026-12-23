import { translator } from './i18n';
import { type Locale } from './locale';

/** A page without content yet: it states that and claims nothing. */
export function Placeholder({ locale, heading }: { locale: Locale; heading: string }) {
  return (
    <>
      <h1>{heading}</h1>
      <p className="muted">{translator(locale)('states.notReady')}</p>
    </>
  );
}
