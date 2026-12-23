import { brand } from '@kp/config';
import { translator } from '../../../lib/i18n';
import { type Locale } from '../../../lib/locale';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = translator(locale as Locale);
  return (
    <>
      <h1>{brand.name}</h1>
      <p className="muted">{t('states.notReady')}</p>
    </>
  );
}
