import { type Locale } from '../../../../lib/locale';
import { Account } from './Account';

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <Account locale={locale as Locale} />;
}
