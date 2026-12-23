import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  childItemParamsSchema,
  childParamsSchema,
  createEmergencyLinkResponseSchema,
  createEmergencyLinkSchema,
  emergencyLinkListSchema,
  emergencyLinkTokenSchema,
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
import { LinksService } from './links.service.js';

type ChildParams = z.output<typeof childParamsSchema>;
type ItemParams = z.output<typeof childItemParamsSchema>;

@Controller('families/:familyId/children/:childId/emergency-links')
export class LinksController {
  constructor(private readonly links: LinksService) {}

  @Policy('emergencyLink.manage')
  @Get()
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const links = await this.links.list({ familyId, childId });
    return serialize(emergencyLinkListSchema, { links });
  }

  @Policy('emergencyLink.manage', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createEmergencyLinkSchema)) { ttl }: z.output<typeof createEmergencyLinkSchema>,
  ) {
    const link = await this.links.create(membership, userId, childId, ttl);
    return serialize(createEmergencyLinkResponseSchema, link);
  }

  /** Hands out the access to medical data, so it is logged like a view. */
  @Policy('emergencyLink.manage', { audit: 'emergencyLink' })
  @Get(':itemId/token')
  async token(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    const token = await this.links.token({ familyId, childId }, itemId);
    return serialize(emergencyLinkTokenSchema, token);
  }

  @Policy('emergencyLink.manage', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async revoke(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.links.revoke(membership, userId, childId, itemId);
  }
}
