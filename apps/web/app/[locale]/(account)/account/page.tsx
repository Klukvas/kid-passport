import { type Locale } from '../../../../lib/locale';
import { titled } from '../../../../lib/metadata';
import { Account } from './Account';

export const generateMetadata = titled('screens.account');

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <Account locale={locale as Locale} />;
}
