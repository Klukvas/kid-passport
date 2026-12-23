import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  consentListSchema,
  consentParamsSchema,
  consentSchema,
  grantConsentSchema,
  withdrawConsentResponseSchema,
  withdrawConsentSchema,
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
import { ConsentsService } from './consents.service.js';

@Controller('families/:familyId/consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Policy('consents.manage')
  @Get()
  async list(@CurrentMembership() membership: MembershipContext) {
    const consents = await this.consents.list(membership.familyId);
    return serialize(consentListSchema, { consents });
  }

  @Policy('consents.manage', { plan: 'ANY' })
  @Post()
  async grant(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Body(zod(grantConsentSchema)) body: z.output<typeof grantConsentSchema>,
  ) {
    return serialize(consentSchema, await this.consents.grant(membership, auth.userId, body));
  }

  @Policy('consents.manage', { plan: 'ANY' })
  @Post(':kind/withdraw')
  @HttpCode(200)
  async withdraw(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(consentParamsSchema)) { kind }: z.output<typeof consentParamsSchema>,
    @Body(zod(withdrawConsentSchema)) { confirm }: z.output<typeof withdrawConsentSchema>,
  ) {
    const result = await this.consents.withdraw(membership, auth.userId, kind, confirm);
    return serialize(withdrawConsentResponseSchema, result);
  }
}
