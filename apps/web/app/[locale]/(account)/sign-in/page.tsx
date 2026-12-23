import { redirect } from 'next/navigation';
import { type Locale } from '../../../../lib/locale';
import { titled } from '../../../../lib/metadata';
import { signedIn } from '../../../../lib/session';
import { SignInForm } from './SignInForm';

export const generateMetadata = titled('auth:webTitle');

export default async function SignInPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (await signedIn()) redirect(`/${locale}/account`);
  return <SignInForm locale={locale as Locale} />;
}
