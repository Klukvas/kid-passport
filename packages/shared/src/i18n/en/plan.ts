export const plan = {
  // `names.free` is never rendered on Android: it speaks of payment.
  names: {
    free: 'Free',
    family: 'Family',
  },
  badge: 'Family plan',
  features: {
    children: 'All children in the family',
    roles: 'Access for relatives and a nanny',
    documents: 'More documents, up to 5 GB',
    parsing: 'Reading medical notes',
    sizesGifts: 'Sizes and gifts',
    summary: 'PDF summary for a child',
  },
  android: {
    title: 'Available in the Family plan',
    text: 'This feature is part of the Family plan.',
    back: 'Back',
  },
  ios: {
    title: 'Family plan',
    text: 'One plan for the whole family.',
    monthly: '{{price}} per month',
    yearly: '{{price}} per year',
    subscribe: 'Subscribe',
    restore: 'Restore purchases',
    manage: 'Manage subscription',
    autoRenew: 'The subscription renews automatically until cancelled.',
    multiple: 'The family has more than one subscription.',
  },
} as const;
