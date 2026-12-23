import { Controller, Get, Header, Inject, Param, Post, Res } from '@nestjs/common';
import { type Response } from 'express';
import { Public } from '../../core/authz/declarations.js';
import { ApiError } from '../../core/http/errors.js';
import { CREEM, FakeCreem, type CreemProvider } from '../../core/providers/creem.js';
import { WebhooksService } from './webhooks.service.js';

const REASON = 'the local checkout page of the fake payment provider; 404 with any other provider';

/**
 * Stands in for the hosted checkout in development and in the website e2e tests. Production
 * refuses to start with the fake provider, so these pages do not exist there.
 */
@Controller('billing/fake-checkout')
export class FakeCheckoutController {
  constructor(
    @Inject(CREEM) private readonly creem: CreemProvider,
    private readonly webhooks: WebhooksService,
  ) {}

  @Public(REASON)
  @Get(':checkoutId')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async page(@Param('checkoutId') checkoutId: string) {
    const checkout = await this.fake().getCheckout(checkoutId);
    if (!checkout) throw new ApiError('NOT_FOUND');
    // The id is one the fake has made itself; nothing else from the request is echoed.
    return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Test checkout</title>
<h1>Test checkout</h1><p>No money is taken. Product: ${checkout.productId.replace(/[^\w-]/g, '')}</p>
<form method="post"><button type="submit">Pay</button></form></html>`;
  }

  /** Sends the signed webhooks through the real handler, then returns to the site. */
  @Public(REASON)
  @Post(':checkoutId')
  async pay(@Param('checkoutId') checkoutId: string, @Res() response: Response) {
    const fake = this.fake();
    const deliveries = fake.completeCheckout(checkoutId);
    if (!deliveries) throw new ApiError('NOT_FOUND');
    for (const { body, headers } of deliveries) {
      await this.webhooks.fromCreem(Buffer.from(body), headers);
    }
    response.redirect(303, fake.successUrl(checkoutId)!);
  }

  private fake(): FakeCreem {
    if (!(this.creem instanceof FakeCreem)) throw new ApiError('NOT_FOUND');
    return this.creem;
  }
}
