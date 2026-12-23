import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { CreemApi } from '../../core/providers/creem-api.js';
import { CREEM, FakeCreem, type CreemProvider } from '../../core/providers/creem.js';
import { RevenueCatApi } from '../../core/providers/revenuecat-api.js';
import {
  FakeRevenueCat,
  REVENUECAT,
  type RevenueCatProvider,
} from '../../core/providers/revenuecat.js';
import { disabled } from '../../core/providers/select.js';
import { NoticesModule } from '../notices/notices.module.js';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { CancellationsService } from './cancellations.service.js';
import { FakeCheckoutController } from './fake-checkout.controller.js';
import { SiteOnly, WebSessionOnly } from './guards.js';
import { BillingHooks } from './hooks.service.js';
import { BillingJobs } from './jobs.js';
import { PlansController } from './plans.controller.js';
import { ProjectionService } from './projection.service.js';
import { SyncService } from './sync.service.js';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

// A switched-off provider must also refuse every webhook.
const refuse = { verifyWebhook: () => false };

function creem(env: Env): CreemProvider {
  if (env.creemProvider === 'fake') return new FakeCreem(env.PUBLIC_WEB_URL);
  if (env.creemProvider === 'creem') {
    return new CreemApi(env.CREEM_API_URL!, env.CREEM_API_KEY!, env.CREEM_WEBHOOK_SECRET!);
  }
  return {
    ...disabled<CreemProvider>([
      'createCheckout',
      'portalLink',
      'cancelSubscription',
      'resumeSubscription',
      'changeProduct',
      'getSubscription',
      'getCheckout',
    ]),
    ...refuse,
  };
}

function revenueCat(env: Env): RevenueCatProvider {
  if (env.revenueCatProvider === 'fake') return new FakeRevenueCat();
  if (env.revenueCatProvider === 'revenuecat') {
    return new RevenueCatApi(env.REVENUECAT_API_URL ?? 'https://api.revenuecat.com', {
      apiKey: env.REVENUECAT_API_KEY!,
      authorization: env.REVENUECAT_WEBHOOK_AUTH!,
      hmacSecret: env.REVENUECAT_WEBHOOK_HMAC_SECRET,
    });
  }
  return { ...disabled<RevenueCatProvider>(['getSubscriber']), ...refuse };
}

@Module({
  imports: [NoticesModule],
  controllers: [BillingController, PlansController, WebhooksController, FakeCheckoutController],
  providers: [
    { provide: CREEM, useFactory: creem, inject: [ENV] },
    { provide: REVENUECAT, useFactory: revenueCat, inject: [ENV] },
    BillingService,
    BillingHooks,
    BillingJobs,
    CancellationsService,
    ProjectionService,
    SyncService,
    WebhooksService,
    WebSessionOnly,
    SiteOnly,
  ],
  exports: [CREEM, REVENUECAT, BillingHooks],
})
export class BillingModule {}
