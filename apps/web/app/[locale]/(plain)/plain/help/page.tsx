import { titled } from '../../../../../lib/metadata';
import { translator } from '../../../../../lib/i18n';
import { type Locale } from '../../../../../lib/locale';
import { Placeholder } from '../../../../../lib/Placeholder';

export const generateMetadata = titled('screens.help');

export default async function HelpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <Placeholder locale={locale as Locale} heading={translator(locale as Locale)('screens.help')} />
  );
}
