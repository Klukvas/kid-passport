import { translator } from '../../../../../lib/i18n';
import { type Locale } from '../../../../../lib/locale';
import { Placeholder } from '../../../../../lib/Placeholder';

export default async function DeleteAccountPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <Placeholder
      locale={locale as Locale}
      heading={translator(locale as Locale)('screens.deleteAccount')}
    />
  );
}
