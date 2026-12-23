import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  familyItemParamsSchema,
  familyParamsSchema,
  leaveFamilySchema,
  memberListSchema,
  memberSchema,
  removalPreviewSchema,
  removedMemberSchema,
  removeMemberQuerySchema,
  updateMemberSchema,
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
import { MembersService } from './members.service.js';

type ItemParams = z.output<typeof familyItemParamsSchema>;

@Controller('families/:familyId')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Policy('members.read')
  @Get('members')
  async list(@Param(zod(familyParamsSchema)) { familyId }: z.output<typeof familyParamsSchema>) {
    return serialize(memberListSchema, { members: await this.members.list(familyId) });
  }

  /** The tier depends on the role that results, so the service checks it. */
  @Policy('members.manage', { plan: 'ANY' })
  @Patch('members/:itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @Body(zod(updateMemberSchema)) body: z.output<typeof updateMemberSchema>,
  ) {
    return serialize(memberSchema, await this.members.update(familyId, userId, itemId, body));
  }

  @Policy('members.manage')
  @Get('members/:itemId/removal-preview')
  async preview(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
  ) {
    return serialize(removalPreviewSchema, await this.members.preview(familyId, itemId));
  }

  @Policy('members.manage', { plan: 'ANY' })
  @Delete('members/:itemId')
  @HttpCode(200)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @Query(zod(removeMemberQuerySchema)) { confirm }: z.output<typeof removeMemberQuerySchema>,
  ) {
    const removed = await this.members.remove(familyId, userId, itemId, confirm);
    return serialize(removedMemberSchema, removed);
  }

  @Policy('family.leave', { plan: 'ANY' })
  @Post('leave')
  @HttpCode(204)
  async leave(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(leaveFamilySchema)) { confirm }: z.output<typeof leaveFamilySchema>,
  ) {
    await this.members.leave(familyId, userId, confirm);
  }
}
