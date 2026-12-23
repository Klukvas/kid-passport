/** Notices about the subscription. No prices and no addresses: both apps show them. */
export const billing = {
  notices: {
    active: {
      title: 'Тариф «Сім’я» діє',
      text: 'Доступ відкрито до {{date}}.',
    },
    canceled: {
      title: 'Підписку скасовано',
      text: 'Тариф «Сім’я» діє до {{date}}. Нових списань не буде.',
    },
    paymentFailed: {
      title: 'Не вдалося списати оплату',
      text: 'Перевірте спосіб оплати. Доступ поки зберігається.',
    },
    ended: {
      title: 'Тариф «Сім’я» закінчився',
      text: 'Дані збережені. Частина можливостей тепер лише для читання.',
    },
    refunded: {
      title: 'Платіж повернено',
      text: 'Доступ за цим платежем припинено.',
    },
    doubleSubscription: {
      title: 'У сім’ї дві підписки',
      text: 'Обидві продовжуються, тож оплата списується двічі. Скасуйте одну з них.',
    },
  },
} as const;
