import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  childParamsSchema,
  childStateSchema,
  deletedChildListSchema,
  familyParamsSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { Policy } from '../../core/authz/declarations.js';
import { CurrentAuth, type AuthContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { LifecycleService } from './lifecycle.service.js';

type ChildParams = z.output<typeof childParamsSchema>;

@Controller('families/:familyId/children')
export class LifecycleController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @Policy('child.delete')
  @Get('deleted')
  async deleted(@Param(zod(familyParamsSchema)) { familyId }: z.output<typeof familyParamsSchema>) {
    return serialize(deletedChildListSchema, await this.lifecycle.deleted(familyId));
  }

  @Policy('child.delete', { plan: 'ANY' })
  @Delete(':childId')
  @HttpCode(204)
  async delete(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { familyId, childId }: ChildParams,
  ) {
    await this.lifecycle.delete(familyId, userId, childId);
  }

  @Policy('child.delete', { plan: 'ANY', deletedChild: true })
  @Post(':childId/restore')
  @HttpCode(200)
  async restore(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { familyId, childId }: ChildParams,
  ) {
    return serialize(childStateSchema, await this.lifecycle.restore(familyId, userId, childId));
  }

  @Policy('child.delete', { plan: 'ANY' })
  @Post(':childId/archive')
  @HttpCode(200)
  async archive(
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { familyId, childId }: ChildParams,
  ) {
    return serialize(childStateSchema, await this.lifecycle.archive(familyId, userId, childId));
  }
}
