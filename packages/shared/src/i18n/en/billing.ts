/** Notices about the subscription. No prices and no addresses: both apps show them. */
export const billing = {
  notices: {
    active: {
      title: 'The Family plan is active',
      text: 'Access is open until {{date}}.',
    },
    canceled: {
      title: 'Subscription canceled',
      text: 'The Family plan works until {{date}}. There will be no further charges.',
    },
    paymentFailed: {
      title: 'A payment did not go through',
      text: 'Check your payment method. Access stays for now.',
    },
    ended: {
      title: 'The Family plan has ended',
      text: 'Your data is kept. Some features are now read-only.',
    },
    refunded: {
      title: 'A payment was refunded',
      text: 'Access from that payment has ended.',
    },
    doubleSubscription: {
      title: 'Your family has two subscriptions',
      text: 'Both renew, so you are charged twice. Cancel one of them.',
    },
  },
} as const;
