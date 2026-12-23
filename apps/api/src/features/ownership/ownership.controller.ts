import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  createTransferSchema,
  emptySchema,
  familyItemParamsSchema,
  familyParamsSchema,
  objectByTokenSchema,
  transferListSchema,
  transferSchema,
} from '@kp/shared';
import { type Request } from 'express';
import { type z } from 'zod';
import { Policy, Public } from '../../core/authz/declarations.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { OwnershipService } from './ownership.service.js';

type FamilyParams = z.output<typeof familyParamsSchema>;
type ItemParams = z.output<typeof familyItemParamsSchema>;

@Controller('families/:familyId/ownership-transfers')
export class FamilyTransfersController {
  constructor(private readonly ownership: OwnershipService) {}

  @Policy('ownership.manage')
  @Get()
  async list(@Param(zod(familyParamsSchema)) { familyId }: FamilyParams) {
    return serialize(transferListSchema, await this.ownership.list(familyId));
  }

  @Policy('ownership.manage', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyParamsSchema)) { familyId }: FamilyParams,
    @Body(zod(createTransferSchema)) body: z.output<typeof createTransferSchema>,
  ) {
    return serialize(transferSchema, await this.ownership.create(familyId, userId, body));
  }

  @Policy('ownership.manage', { plan: 'ANY' })
  @Post(':itemId/object')
  @HttpCode(200)
  async object(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyItemParamsSchema)) { familyId, itemId }: ItemParams,
  ) {
    return serialize(transferSchema, await this.ownership.object(familyId, userId, itemId));
  }

  @Policy('ownership.manage', { plan: 'ANY' })
  @Post(':itemId/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(familyItemParamsSchema)) { familyId, itemId }: ItemParams,
  ) {
    return serialize(transferSchema, await this.ownership.cancel(familyId, userId, itemId));
  }
}

@Controller('ownership-transfers')
export class TransfersController {
  constructor(private readonly ownership: OwnershipService) {}

  @Public('the owner may have lost access to the app; the token from the letter is the proof')
  @Post('object-by-token')
  @HttpCode(200)
  async objectByToken(
    @Body(zod(objectByTokenSchema)) { token }: z.output<typeof objectByTokenSchema>,
    @Req() request: Request,
  ) {
    await this.ownership.objectByToken(token, request.ip ?? '');
    return serialize(emptySchema, {});
  }
}
