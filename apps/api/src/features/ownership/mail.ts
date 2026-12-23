import { brand } from '@kp/config';
import { type MailMessage } from '../../core/mail/mail.js';
import { type Locale } from '../../generated/prisma/client.js';
import { fillDate } from '../members/mail/family-mail.js';

const TEXTS: Record<Locale, { subject: string; body: string }> = {
  uk: {
    subject: '{{brand}}: запит на передачу сім’ї',
    body: 'Інший із батьків просить передати йому права власника вашої сім’ї в {{brand}}. Якщо ви не заперечите, це станеться {{date}}.\n\nЩоб заперечити, відкрийте застосунок або це посилання:\n{{link}}',
  },
  pl: {
    subject: '{{brand}}: prośba o przekazanie rodziny',
    body: 'Drugie z rodziców prosi o przekazanie mu praw właściciela Twojej rodziny w {{brand}}. Jeśli nie zgłosisz sprzeciwu, nastąpi to {{date}}.\n\nAby zgłosić sprzeciw, otwórz aplikację lub ten link:\n{{link}}',
  },
  en: {
    subject: '{{brand}}: a request to take over your family',
    body: 'The other parent asks to become the owner of your family in {{brand}}. Unless you object, this happens on {{date}}.\n\nTo object, open the app or this link:\n{{link}}',
  },
};

export function transferRequestMail(
  to: string,
  locale: Locale,
  { date, link }: { date: string; link: string },
  brandName: string = brand.name,
): MailMessage {
  const { subject, body } = TEXTS[locale];
  const fill = (template: string) =>
    fillDate(template.replaceAll('{{brand}}', brandName), date).replace('{{link}}', link);
  return { to, subject: fill(subject), text: fill(body) };
}
