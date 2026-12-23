import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  acceptedInviteSchema,
  acceptInviteSchema,
  createdInviteSchema,
  createInviteSchema,
  familyItemParamsSchema,
  familyParamsSchema,
  inviteListSchema,
  invitePreviewSchema,
  previewInviteSchema,
} from '@kp/shared';
import { type Request } from 'express';
import { type z } from 'zod';
import { Authenticated, Policy } from '../../core/authz/declarations.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { InvitesService } from './invites.service.js';

type FamilyParams = z.output<typeof familyParamsSchema>;

@Controller('families/:familyId/invites')
export class FamilyInvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Policy('members.manage')
  @Get()
  async list(@Param(zod(familyParamsSchema)) { familyId }: FamilyParams) {
    return serialize(inviteListSchema, { invites: await this.invites.list(familyId) });
  }

  /** A second parent comes with every plan, so the service checks the tier of the role. */
  @Policy('members.manage', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyParamsSchema)) { familyId }: FamilyParams,
    @Body(zod(createInviteSchema)) body: z.output<typeof createInviteSchema>,
  ) {
    return serialize(createdInviteSchema, await this.invites.create(familyId, userId, body));
  }

  @Policy('members.manage', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async revoke(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyItemParamsSchema))
    { familyId, itemId }: z.output<typeof familyItemParamsSchema>,
  ) {
    await this.invites.revoke(familyId, userId, itemId);
  }
}

@Controller('invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  /** POST, so that the secret is in no URL. */
  @Authenticated({ plan: 'ANY' })
  @Post('preview')
  @HttpCode(200)
  async preview(
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(previewInviteSchema)) body: z.output<typeof previewInviteSchema>,
    @Req() request: Request,
  ) {
    const found = await this.invites.preview(body, userId, request.ip ?? '');
    return serialize(invitePreviewSchema, found);
  }

  @Authenticated({ plan: 'ANY' })
  @Post('accept')
  @HttpCode(200)
  async accept(
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(acceptInviteSchema)) body: z.output<typeof acceptInviteSchema>,
    @Req() request: Request,
  ) {
    const { displayName, ...secret } = body;
    const joined = await this.invites.accept(secret, userId, request.ip ?? '', displayName);
    return serialize(acceptedInviteSchema, joined);
  }
}
