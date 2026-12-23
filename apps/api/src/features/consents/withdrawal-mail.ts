import { brand } from '@kp/config';
import { type MailMessage } from '../../core/mail/mail.js';
import { type Locale } from '../../generated/prisma/client.js';

// No names and no kind of data: the letter only asks to open the app.
const TEXTS: Record<Locale, { subject: string; body: string }> = {
  uk: {
    subject: '{{brand}}: у вашій сім’ї відкликано згоду',
    body: 'Один із батьків відкликав згоду в {{brand}}. Відкрийте застосунок, щоб переглянути зміни.',
  },
  pl: {
    subject: '{{brand}}: w Twojej rodzinie wycofano zgodę',
    body: 'Jedno z rodziców wycofało zgodę w {{brand}}. Otwórz aplikację, aby zobaczyć zmiany.',
  },
  en: {
    subject: '{{brand}}: a consent was withdrawn in your family',
    body: 'A parent in your family withdrew a consent in {{brand}}. Open the app to see what changed.',
  },
};

export function consentWithdrawnMail(
  to: string,
  locale: Locale,
  brandName: string = brand.name,
): MailMessage {
  const { subject, body } = TEXTS[locale];
  const fill = (template: string) => template.replaceAll('{{brand}}', brandName);
  return { to, subject: fill(subject), text: fill(body) };
}
