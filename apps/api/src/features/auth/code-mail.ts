import { brand } from '@kp/config';
import { resources } from '@kp/shared';
import { type MailMessage } from '../../core/mail/mail.js';
import { type Locale } from '../../generated/prisma/client.js';

export function loginCodeMail(
  to: string,
  locale: Locale,
  code: string,
  minutes: number,
  brandName: string = brand.name,
): MailMessage {
  const text = resources[locale].auth.mail;
  const forms: Record<string, string | undefined> = text;
  const expires =
    forms[`expires_${new Intl.PluralRules(locale).select(minutes)}`] ?? text.expires_other;
  const fill = (template: string) =>
    template
      .replaceAll('{{brand}}', brandName)
      .replaceAll('{{code}}', code)
      .replaceAll('{{count}}', String(minutes));
  return {
    to,
    subject: fill(text.subject),
    text: [text.body, expires, text.ignore].map(fill).join('\n\n'),
    code,
  };
}
