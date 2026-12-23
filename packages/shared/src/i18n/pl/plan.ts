export const plan = {
  // `names.free` is never rendered on Android: it speaks of payment.
  names: {
    free: 'Darmowy',
    family: 'Rodzina',
  },
  badge: 'Plan „Rodzina”',
  features: {
    children: 'Wszystkie dzieci w rodzinie',
    roles: 'Dostęp dla bliskich i niani',
    documents: 'Więcej dokumentów, do 5 GB',
    parsing: 'Odczytywanie zaświadczeń',
    sizesGifts: 'Rozmiary i prezenty',
    summary: 'Podsumowanie dziecka w PDF',
  },
  android: {
    title: 'Dostępne w planie „Rodzina”',
    text: 'Ta funkcja należy do planu „Rodzina”.',
    back: 'Wstecz',
  },
  ios: {
    title: 'Plan „Rodzina”',
    text: 'Jeden plan dla całej rodziny.',
    monthly: '{{price}} miesięcznie',
    yearly: '{{price}} rocznie',
    subscribe: 'Subskrybuj',
    restore: 'Przywróć zakupy',
    manage: 'Zarządzaj subskrypcją',
    autoRenew: 'Subskrypcja odnawia się automatycznie, dopóki jej nie anulujesz.',
    multiple: 'Rodzina ma kilka subskrypcji.',
  },
} as const;
