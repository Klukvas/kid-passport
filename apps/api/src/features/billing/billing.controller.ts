import { Body, Controller, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import {
  activeChildResponseSchema,
  activeChildSchema,
  changePeriodSchema,
  checkoutResponseSchema,
  checkoutSchema,
  familyBillingSchema,
  portalResponseSchema,
  storeIntentResponseSchema,
  storeSyncResponseSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { Policy } from '../../core/authz/declarations.js';
import {
  CurrentAuth,
  CurrentMembership,
  type AuthContext,
  type MembershipContext,
} from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { BillingService } from './billing.service.js';
import { WebSessionOnly } from './guards.js';

@Controller('families/:familyId')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Policy('billing.manage')
  @UseGuards(WebSessionOnly)
  @Get('billing')
  async read(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(familyBillingSchema, await this.billing.view(familyId, userId));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/checkout')
  async checkout(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(checkoutSchema)) { period }: z.output<typeof checkoutSchema>,
  ) {
    return serialize(checkoutResponseSchema, await this.billing.checkout(familyId, userId, period));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/portal')
  @HttpCode(200)
  async portal(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(portalResponseSchema, await this.billing.portal(familyId, userId));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(familyBillingSchema, await this.billing.cancel(familyId, userId));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/resume')
  @HttpCode(200)
  async resume(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(familyBillingSchema, await this.billing.resume(familyId, userId));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/change-period')
  @HttpCode(200)
  async changePeriod(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(changePeriodSchema)) { period }: z.output<typeof changePeriodSchema>,
  ) {
    const view = await this.billing.changePeriod(familyId, userId, period);
    return serialize(familyBillingSchema, view);
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @UseGuards(WebSessionOnly)
  @Post('billing/creem/sync')
  @HttpCode(200)
  async sync(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(familyBillingSchema, await this.billing.refresh(familyId, userId));
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @Post('billing/store-intent')
  @HttpCode(200)
  async storeIntent(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    const intent = await this.billing.storeIntent(familyId, userId);
    return serialize(storeIntentResponseSchema, intent);
  }

  @Policy('billing.manage', { plan: 'ANY' })
  @Post('billing/store-sync')
  @HttpCode(200)
  async storeSync(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    return serialize(storeSyncResponseSchema, await this.billing.storeSync(familyId, userId));
  }

  @Policy('family.activeChild', { plan: 'ANY' })
  @Put('active-child')
  async activeChild(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(activeChildSchema)) { childId }: z.output<typeof activeChildSchema>,
  ) {
    const result = await this.billing.setActiveChild(familyId, userId, childId);
    return serialize(activeChildResponseSchema, result);
  }
}
