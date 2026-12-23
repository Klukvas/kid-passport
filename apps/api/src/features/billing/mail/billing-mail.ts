import { brand } from '@kp/config';
import { type MailMessage } from '../../../core/mail/mail.js';
import { type Locale } from '../../../generated/prisma/client.js';
import { type NoticeKind } from '../projection.service.js';

export interface BillingMail {
  kind: NoticeKind;
  source: 'web' | 'store';
  date?: Date;
  /** Minor units. */
  amount?: number;
  currency?: string;
}

interface Texts {
  subjects: Record<NoticeKind, string>;
  bodies: Record<NoticeKind, string>;
  paid: string;
  manage: Record<BillingMail['source'], string>;
}

// No names of family members or children, and no links: the letter says where to go.
const TEXTS: Record<Locale, Texts> = {
  uk: {
    subjects: {
      active: 'тариф «Сім’я» діє',
      canceled: 'підписку скасовано',
      paymentFailed: 'не вдалося списати оплату',
      ended: 'тариф «Сім’я» закінчився',
      refunded: 'платіж повернено',
      doubleSubscription: 'у вашої сім’ї дві підписки',
      payerLeft: 'ваша підписка ще діє',
    },
    bodies: {
      active: 'Тариф «Сім’я» в {{brand}} оплачено. Доступ відкрито до {{date}}.',
      canceled:
        'Підписку {{brand}} скасовано. Тариф «Сім’я» діє до {{date}}, нових списань не буде.',
      paymentFailed:
        'Не вдалося списати оплату за тариф «Сім’я» в {{brand}}. Перевірте спосіб оплати.',
      ended: 'Тариф «Сім’я» в {{brand}} закінчився. Нічого не видалено.',
      refunded: 'Платіж за тариф «Сім’я» в {{brand}} повернено, доступ за ним припинено.',
      doubleSubscription:
        'У вашій сім’ї в {{brand}} діють дві підписки, і обидві продовжуються: оплата списується двічі. Скасуйте одну з них: на сайті, де її оформлено, або в налаштуваннях підписок App Store. Повернення не відбувається автоматично.',
      payerLeft:
        'Ви більше не в сім’ї в {{brand}}, але оплачена вами підписка продовжує списуватися. Якщо вона вам не потрібна, скасуйте її.',
    },
    paid: 'Сума: {{amount}}.',
    manage: {
      web: 'Керувати підпискою можна в кабінеті на сайті, де її оформлено, або за посиланням із квитанції про оплату.',
      store: 'Керувати підпискою можна в налаштуваннях підписок App Store на вашому пристрої.',
    },
  },
  pl: {
    subjects: {
      active: 'plan „Rodzina” jest aktywny',
      canceled: 'subskrypcja anulowana',
      paymentFailed: 'nie udało się pobrać płatności',
      ended: 'plan „Rodzina” się skończył',
      refunded: 'płatność zwrócona',
      doubleSubscription: 'Twoja rodzina ma dwie subskrypcje',
      payerLeft: 'Twoja subskrypcja nadal działa',
    },
    bodies: {
      active: 'Plan „Rodzina” w {{brand}} został opłacony. Dostęp otwarty do {{date}}.',
      canceled:
        'Subskrypcja {{brand}} została anulowana. Plan „Rodzina” działa do {{date}}, nie będzie kolejnych opłat.',
      paymentFailed:
        'Nie udało się pobrać płatności za plan „Rodzina” w {{brand}}. Sprawdź metodę płatności.',
      ended: 'Plan „Rodzina” w {{brand}} się skończył. Nic nie zostało usunięte.',
      refunded:
        'Płatność za plan „Rodzina” w {{brand}} została zwrócona, dostęp z niej zakończony.',
      doubleSubscription:
        'Twoja rodzina w {{brand}} ma dwie subskrypcje i obie się odnawiają: opłata jest pobierana dwa razy. Anuluj jedną z nich: na stronie, na której została wykupiona, albo w ustawieniach subskrypcji App Store. Zwrot nie następuje automatycznie.',
      payerLeft:
        'Nie należysz już do rodziny w {{brand}}, ale opłacana przez Ciebie subskrypcja nadal pobiera opłaty. Jeśli jej nie potrzebujesz, anuluj ją.',
    },
    paid: 'Kwota: {{amount}}.',
    manage: {
      web: 'Subskrypcją zarządzisz w panelu na stronie, na której została wykupiona, albo przez link z potwierdzenia płatności.',
      store: 'Subskrypcją zarządzisz w ustawieniach subskrypcji App Store na swoim urządzeniu.',
    },
  },
  en: {
    subjects: {
      active: 'the Family plan is active',
      canceled: 'subscription canceled',
      paymentFailed: 'a payment did not go through',
      ended: 'the Family plan has ended',
      refunded: 'a payment was refunded',
      doubleSubscription: 'your family has two subscriptions',
      payerLeft: 'your subscription is still running',
    },
    bodies: {
      active: 'The Family plan in {{brand}} is paid. Access is open until {{date}}.',
      canceled:
        'Your {{brand}} subscription is canceled. The Family plan works until {{date}}; there will be no further charges.',
      paymentFailed:
        'A payment for the Family plan in {{brand}} did not go through. Please check your payment method.',
      ended: 'The Family plan in {{brand}} has ended. Nothing was deleted.',
      refunded:
        'A payment for the Family plan in {{brand}} was refunded, and the access it gave has ended.',
      doubleSubscription:
        'Your family in {{brand}} has two subscriptions and both renew, so you are charged twice. Cancel one of them: on the website where it was bought, or in the App Store subscription settings. Nothing is refunded automatically.',
      payerLeft:
        'You are no longer in the family in {{brand}}, but the subscription you pay for keeps charging. Cancel it if you do not need it.',
    },
    paid: 'Amount: {{amount}}.',
    manage: {
      web: 'You can manage the subscription in the account on the website where you bought it, or through the link in your payment receipt.',
      store:
        'You can manage the subscription in the App Store subscription settings on your device.',
    },
  },
};

export function billingMail(
  to: string,
  locale: Locale,
  timeZone: string,
  mail: BillingMail,
  brandName: string = brand.name,
): MailMessage {
  const texts = TEXTS[locale];
  const date = mail.date
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone }).format(mail.date)
    : '—';
  const amount =
    mail.kind === 'active' && mail.amount && mail.currency
      ? texts.paid.replace(
          '{{amount}}',
          new Intl.NumberFormat(locale, { style: 'currency', currency: mail.currency }).format(
            mail.amount / 100,
          ),
        )
      : undefined;
  // Ukrainian long dates end with a period of their own.
  const body = texts.bodies[mail.kind]
    .replaceAll('{{brand}}', brandName)
    .replace('{{date}}.', date.endsWith('.') ? date : `${date}.`)
    .replace('{{date}}', date);
  // The advice for two subscriptions names both places itself.
  const manage = mail.kind === 'doubleSubscription' ? undefined : texts.manage[mail.source];
  return {
    to,
    subject: `${brandName}: ${texts.subjects[mail.kind]}`,
    text: [body, amount, manage].filter(Boolean).join('\n\n'),
  };
}
