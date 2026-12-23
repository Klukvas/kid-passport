/** Notices about the subscription. No prices and no addresses: both apps show them. */
export const billing = {
  notices: {
    active: {
      title: 'Plan „Rodzina” jest aktywny',
      text: 'Dostęp otwarty do {{date}}.',
    },
    canceled: {
      title: 'Subskrypcja anulowana',
      text: 'Plan „Rodzina” działa do {{date}}. Nie będzie kolejnych opłat.',
    },
    paymentFailed: {
      title: 'Nie udało się pobrać płatności',
      text: 'Sprawdź metodę płatności. Dostęp na razie pozostaje.',
    },
    ended: {
      title: 'Plan „Rodzina” się skończył',
      text: 'Dane są zachowane. Część funkcji jest teraz tylko do odczytu.',
    },
    refunded: {
      title: 'Płatność zwrócona',
      text: 'Dostęp z tej płatności został zakończony.',
    },
    doubleSubscription: {
      title: 'Rodzina ma dwie subskrypcje',
      text: 'Obie się odnawiają, więc opłata jest pobierana dwa razy. Anuluj jedną z nich.',
    },
  },
} as const;
