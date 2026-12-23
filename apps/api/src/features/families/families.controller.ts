import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { createFamilyResponseSchema, familySchema, updateFamilySchema } from '@kp/shared';
import { type z } from 'zod';
import { Authenticated, Policy } from '../../core/authz/declarations.js';
import {
  CurrentAuth,
  CurrentMembership,
  type AuthContext,
  type MembershipContext,
} from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { FamiliesService } from './families.service.js';

@Controller('families')
export class FamiliesController {
  constructor(private readonly families: FamiliesService) {}

  /** Validated in the service: "today" depends on the time zone of the user. */
  @Authenticated({ plan: 'ANY' })
  @Post()
  async create(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    return serialize(createFamilyResponseSchema, await this.families.create(auth.userId, body));
  }

  @Policy('family.read')
  @Get(':familyId')
  async read(@CurrentMembership() membership: MembershipContext) {
    return serialize(familySchema, await this.families.read(membership.familyId, membership));
  }

  @Policy('family.write', { plan: 'ANY' })
  @Patch(':familyId')
  async update(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(updateFamilySchema)) body: z.output<typeof updateFamilySchema>,
  ) {
    const family = await this.families.update(membership.familyId, membership, userId, body);
    return serialize(familySchema, family);
  }
}
