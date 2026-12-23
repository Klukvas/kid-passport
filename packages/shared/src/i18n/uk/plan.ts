export const plan = {
  // `names.free` is never rendered on Android: it speaks of payment.
  names: {
    free: 'Безкоштовний',
    family: 'Сім’я',
  },
  badge: 'Тариф «Сім’я»',
  features: {
    children: 'Усі діти в сім’ї',
    roles: 'Доступ для рідних і няні',
    documents: 'Більше документів, до 5 ГБ',
    parsing: 'Розпізнавання довідок',
    sizesGifts: 'Розміри та подарунки',
    summary: 'PDF-зведення про дитину',
  },
  android: {
    title: 'Доступно в тарифі «Сім’я»',
    text: 'Ця можливість входить у тариф «Сім’я».',
    back: 'Назад',
  },
  ios: {
    title: 'Тариф «Сім’я»',
    text: 'Один тариф на всю сім’ю.',
    monthly: '{{price}} на місяць',
    yearly: '{{price}} на рік',
    subscribe: 'Оформити підписку',
    restore: 'Відновити покупки',
    manage: 'Керувати підпискою',
    autoRenew: 'Підписка поновлюється автоматично, доки її не скасовано.',
    multiple: 'У сім’ї кілька підписок.',
  },
} as const;
