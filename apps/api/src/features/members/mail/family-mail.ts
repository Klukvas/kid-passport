import { brand } from '@kp/config';
import { type MailMessage } from '../../../core/mail/mail.js';
import { type Locale } from '../../../generated/prisma/client.js';

export type FamilyMailKind =
  | 'memberJoined'
  | 'accessEnded'
  | 'accessEndedExport'
  | 'accessChanged'
  | 'accessChangedExport'
  | 'parentEnded'
  | 'parentEndedRecords'
  | 'snapshotRequested'
  | 'ownershipChanged'
  | 'ownershipObjected'
  | 'childDeleted'
  | 'adultSoon'
  | 'adult';

type Text = { subject: string; body: string };

// Neutral on purpose: no names and nothing about anyone's health. Details are shown in the app.
const TEXTS: Record<Locale, Record<FamilyMailKind, Text>> = {
  uk: {
    memberJoined: {
      subject: '{{brand}}: у вашій сім’ї новий учасник',
      body: 'До вашої сім’ї в {{brand}} приєднався новий учасник. Відкрийте застосунок, щоб переглянути список учасників.',
    },
    accessEnded: {
      subject: '{{brand}}: доступ до сім’ї припинено',
      body: 'Ваш доступ до сім’ї в {{brand}} припинено.',
    },
    accessEndedExport: {
      subject: '{{brand}}: доступ до сім’ї припинено',
      body: 'Ваш доступ до сім’ї в {{brand}} припинено. Копію даних можна отримати в застосунку до {{date}}.',
    },
    accessChanged: {
      subject: '{{brand}}: ваш доступ змінено',
      body: 'Ваш доступ до сім’ї в {{brand}} змінено. Відкрийте застосунок, щоб переглянути зміни.',
    },
    accessChangedExport: {
      subject: '{{brand}}: ваш доступ змінено',
      body: 'Ваш доступ до сім’ї в {{brand}} змінено. Копію даних можна отримати в застосунку до {{date}}.',
    },
    parentEndedRecords: {
      subject: '{{brand}}: склад батьків у сім’ї змінився',
      body: 'У вашій сім’ї в {{brand}} один з учасників більше не має батьківського доступу. Відкриті запрошення та посилання сім’ї вимкнено. Частину записів, які внесла ця людина, буде видалено {{date}}. Щоб зберегти їх, надайте свою згоду в застосунку до цього часу.',
    },
    snapshotRequested: {
      subject: '{{brand}}: копія даних сім’ї',
      body: 'У вашій сім’ї в {{brand}} новий власник прибирає частину записів. Копію даних можна отримати в застосунку до {{date}}.',
    },
    parentEnded: {
      subject: '{{brand}}: склад батьків у сім’ї змінився',
      body: 'У вашій сім’ї в {{brand}} один з учасників більше не має батьківського доступу. Відкриті запрошення та посилання сім’ї вимкнено. За потреби створіть нові QR-коди в застосунку.',
    },
    ownershipChanged: {
      subject: '{{brand}}: власник сім’ї змінився',
      body: 'У вашій сім’ї в {{brand}} змінився власник. Відкрийте застосунок, щоб переглянути зміни.',
    },
    ownershipObjected: {
      subject: '{{brand}}: запит на передачу сім’ї відхилено',
      body: 'Власник відхилив запит на передачу сім’ї в {{brand}}.',
    },
    childDeleted: {
      subject: '{{brand}}: профіль у сім’ї видалено',
      body: 'У вашій сім’ї в {{brand}} видалено профіль дитини. Його можна відновити в застосунку протягом 30 днів.',
    },
    adultSoon: {
      subject: '{{brand}}: скоро повноліття',
      body: '{{date}} один із профілів у вашій сім’ї в {{brand}} досягне повноліття. Відкрийте застосунок, щоб переглянути, що можна зробити.',
    },
    adult: {
      subject: '{{brand}}: настало повноліття',
      body: 'Один із профілів у вашій сім’ї в {{brand}} досяг повноліття. Відкрийте застосунок, щоб обрати, що робити далі.',
    },
  },
  pl: {
    memberJoined: {
      subject: '{{brand}}: nowa osoba w Twojej rodzinie',
      body: 'Do Twojej rodziny w {{brand}} dołączyła nowa osoba. Otwórz aplikację, aby zobaczyć listę członków.',
    },
    accessEnded: {
      subject: '{{brand}}: dostęp do rodziny zakończony',
      body: 'Twój dostęp do rodziny w {{brand}} został zakończony.',
    },
    accessEndedExport: {
      subject: '{{brand}}: dostęp do rodziny zakończony',
      body: 'Twój dostęp do rodziny w {{brand}} został zakończony. Kopię danych można pobrać w aplikacji do {{date}}.',
    },
    accessChanged: {
      subject: '{{brand}}: Twój dostęp został zmieniony',
      body: 'Twój dostęp do rodziny w {{brand}} został zmieniony. Otwórz aplikację, aby zobaczyć zmiany.',
    },
    accessChangedExport: {
      subject: '{{brand}}: Twój dostęp został zmieniony',
      body: 'Twój dostęp do rodziny w {{brand}} został zmieniony. Kopię danych można pobrać w aplikacji do {{date}}.',
    },
    parentEndedRecords: {
      subject: '{{brand}}: zmiana wśród rodziców w rodzinie',
      body: 'W Twojej rodzinie w {{brand}} jedna z osób nie ma już dostępu rodzica. Otwarte zaproszenia i linki rodziny zostały wyłączone. Część wpisów dodanych przez tę osobę zostanie usunięta {{date}}. Aby je zachować, wyraź do tego czasu swoją zgodę w aplikacji.',
    },
    snapshotRequested: {
      subject: '{{brand}}: kopia danych rodziny',
      body: 'W Twojej rodzinie w {{brand}} nowy właściciel usuwa część wpisów. Kopię danych można pobrać w aplikacji do {{date}}.',
    },
    parentEnded: {
      subject: '{{brand}}: zmiana wśród rodziców w rodzinie',
      body: 'W Twojej rodzinie w {{brand}} jedna z osób nie ma już dostępu rodzica. Otwarte zaproszenia i linki rodziny zostały wyłączone. W razie potrzeby utwórz w aplikacji nowe kody QR.',
    },
    ownershipChanged: {
      subject: '{{brand}}: zmienił się właściciel rodziny',
      body: 'W Twojej rodzinie w {{brand}} zmienił się właściciel. Otwórz aplikację, aby zobaczyć zmiany.',
    },
    ownershipObjected: {
      subject: '{{brand}}: prośba o przekazanie rodziny odrzucona',
      body: 'Właściciel odrzucił prośbę o przekazanie rodziny w {{brand}}.',
    },
    childDeleted: {
      subject: '{{brand}}: usunięto profil w rodzinie',
      body: 'W Twojej rodzinie w {{brand}} usunięto profil dziecka. Można go przywrócić w aplikacji przez 30 dni.',
    },
    adultSoon: {
      subject: '{{brand}}: zbliża się pełnoletność',
      body: '{{date}} jeden z profili w Twojej rodzinie w {{brand}} osiągnie pełnoletność. Otwórz aplikację, aby sprawdzić, co można zrobić.',
    },
    adult: {
      subject: '{{brand}}: pełnoletność',
      body: 'Jeden z profili w Twojej rodzinie w {{brand}} osiągnął pełnoletność. Otwórz aplikację, aby wybrać, co dalej.',
    },
  },
  en: {
    memberJoined: {
      subject: '{{brand}}: someone joined your family',
      body: 'A new member joined your family in {{brand}}. Open the app to see the list of members.',
    },
    accessEnded: {
      subject: '{{brand}}: your access to a family ended',
      body: 'Your access to a family in {{brand}} ended.',
    },
    accessEndedExport: {
      subject: '{{brand}}: your access to a family ended',
      body: 'Your access to a family in {{brand}} ended. You can get a copy of the data in the app until {{date}}.',
    },
    accessChanged: {
      subject: '{{brand}}: your access was changed',
      body: 'Your access to a family in {{brand}} was changed. Open the app to see what changed.',
    },
    accessChangedExport: {
      subject: '{{brand}}: your access was changed',
      body: 'Your access to a family in {{brand}} was changed. You can get a copy of the data in the app until {{date}}.',
    },
    parentEndedRecords: {
      subject: '{{brand}}: a change among the parents of your family',
      body: 'In your family in {{brand}}, one person no longer has parental access. Open invitations and links of the family were switched off. Some records that person added will be deleted on {{date}}. To keep them, give your consent in the app before then.',
    },
    snapshotRequested: {
      subject: '{{brand}}: a copy of your family data',
      body: 'In your family in {{brand}} the new owner is removing some records. You can get a copy of the data in the app until {{date}}.',
    },
    parentEnded: {
      subject: '{{brand}}: a change among the parents of your family',
      body: 'In your family in {{brand}}, one person no longer has parental access. Open invitations and links of the family were switched off. Create new QR codes in the app if you need them.',
    },
    ownershipChanged: {
      subject: '{{brand}}: your family has a new owner',
      body: 'The owner of your family in {{brand}} changed. Open the app to see what changed.',
    },
    ownershipObjected: {
      subject: '{{brand}}: the ownership request was declined',
      body: 'The owner declined the request to take over the family in {{brand}}.',
    },
    childDeleted: {
      subject: '{{brand}}: a profile was deleted in your family',
      body: 'A child profile was deleted in your family in {{brand}}. It can be restored in the app for 30 days.',
    },
    adultSoon: {
      subject: '{{brand}}: coming of age soon',
      body: 'On {{date}} one of the profiles in your family in {{brand}} comes of age. Open the app to see what you can do.',
    },
    adult: {
      subject: '{{brand}}: coming of age',
      body: 'One of the profiles in your family in {{brand}} has come of age. Open the app to choose what happens next.',
    },
  },
};

export function familyMail(
  to: string,
  locale: Locale,
  kind: FamilyMailKind,
  date: string,
  brandName: string = brand.name,
): MailMessage {
  const { subject, body } = TEXTS[locale][kind];
  const fill = (template: string) => fillDate(template.replaceAll('{{brand}}', brandName), date);
  return { to, subject: fill(subject), text: fill(body) };
}

/** A Ukrainian long date ends in "р.": the period that closes the sentence is already there. */
export function fillDate(template: string, date: string): string {
  return template.replaceAll(date.endsWith('.') ? /\{\{date\}\}\.?/g : /\{\{date\}\}/g, date);
}

export function formatMailDate(
  at: Date,
  locale: Locale,
  timeZone: string,
  withTime = false,
): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    ...(withTime && { timeStyle: 'short' }),
    timeZone,
  }).format(at);
}
