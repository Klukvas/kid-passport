import { Controller, HttpCode, Post, Req, type RawBodyRequest } from '@nestjs/common';
import { type Request } from 'express';
import { Webhook } from '../../core/authz/declarations.js';
import { WebhooksService } from './webhooks.service.js';

/** 200 once the event is stored; any failure makes the provider send it again. */
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Webhook('creem', 'HMAC-SHA256 of the raw body in creem-signature')
  @Post('creem')
  @HttpCode(200)
  async creem(@Req() request: RawBodyRequest<Request>) {
    await this.webhooks.fromCreem(request.rawBody, request.headers);
    return {};
  }

  @Webhook('revenuecat', 'Authorization header and the timestamped HMAC of the raw body')
  @Post('revenuecat')
  @HttpCode(200)
  async revenueCat(@Req() request: RawBodyRequest<Request>) {
    await this.webhooks.fromRevenueCat(request.rawBody, request.headers);
    return {};
  }
}
