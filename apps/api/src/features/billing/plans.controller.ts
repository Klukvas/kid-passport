import { Controller, Get, UseGuards } from '@nestjs/common';
import { webPlansSchema } from '@kp/shared';
import { Public } from '../../core/authz/declarations.js';
import { serialize } from '../../core/http/serialize.js';
import { BillingService } from './billing.service.js';
import { SiteOnly } from './guards.js';

@Controller('billing/plans')
export class PlansController {
  constructor(private readonly billing: BillingService) {}

  @Public('the price list of the website, shown before sign-in')
  @UseGuards(SiteOnly)
  @Get()
  read() {
    return serialize(webPlansSchema, this.billing.webPlans());
  }
}
