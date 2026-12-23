import { titled } from '../../../../../lib/metadata';
import { translator } from '../../../../../lib/i18n';
import { type Locale } from '../../../../../lib/locale';
import { Placeholder } from '../../../../../lib/Placeholder';

export const generateMetadata = titled('screens.privacy');

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <Placeholder
      locale={locale as Locale}
      heading={translator(locale as Locale)('screens.privacy')}
    />
  );
}
