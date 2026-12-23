import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { CREEM, FakeCreem, type CreemProvider } from '../../core/providers/creem.js';
import {
  FakeRevenueCat,
  REVENUECAT,
  type RevenueCatProvider,
} from '../../core/providers/revenuecat.js';
import { disabled, notImplemented } from '../../core/providers/select.js';

// A switched-off provider must also refuse every webhook.
const refuse = { verifyWebhook: () => false };

function creem(env: Env): CreemProvider {
  if (env.creemProvider === 'fake') return new FakeCreem();
  if (env.creemProvider === 'creem') return notImplemented('CREEM_PROVIDER=creem');
  return {
    ...disabled<CreemProvider>([
      'createCheckout',
      'portalLink',
      'cancelSubscription',
      'resumeSubscription',
      'changeProduct',
      'getSubscription',
    ]),
    ...refuse,
  };
}

function revenueCat(env: Env): RevenueCatProvider {
  if (env.revenueCatProvider === 'fake') return new FakeRevenueCat();
  if (env.revenueCatProvider === 'revenuecat') {
    return notImplemented('REVENUECAT_PROVIDER=revenuecat');
  }
  return { ...disabled<RevenueCatProvider>(['getSubscriber']), ...refuse };
}

@Module({
  providers: [
    { provide: CREEM, useFactory: creem, inject: [ENV] },
    { provide: REVENUECAT, useFactory: revenueCat, inject: [ENV] },
  ],
  exports: [CREEM, REVENUECAT],
})
export class BillingModule {}
