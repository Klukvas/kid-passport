import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  childItemParamsSchema,
  childParamsSchema,
  createVisitSchema,
  updateVisitSchema,
  visitListSchema,
  visitSchema,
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
import { VisitsService } from './visits.service.js';

type ChildParams = z.output<typeof childParamsSchema>;
type ItemParams = z.output<typeof childItemParamsSchema>;

@Controller('families/:familyId/children/:childId/visits')
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Policy('visits.read', { audit: 'visits' })
  @Get()
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const visits = await this.visits.list({ familyId, childId });
    return serialize(visitListSchema, { visits });
  }

  @Policy('visits.read', { audit: 'visits' })
  @Get(':itemId')
  async read(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    return serialize(visitSchema, await this.visits.read({ familyId, childId }, itemId));
  }

  @Policy('visits.write', { plan: 'RW' })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createVisitSchema)) body: z.output<typeof createVisitSchema>,
  ) {
    return serialize(visitSchema, await this.visits.create({ familyId, childId }, userId, body));
  }

  @Policy('visits.write', { plan: 'RW' })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateVisitSchema)) body: z.output<typeof updateVisitSchema>,
  ) {
    const visit = await this.visits.update({ familyId, childId }, userId, itemId, body);
    return serialize(visitSchema, visit);
  }

  @Policy('visits.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    await this.visits.remove({ familyId, childId }, userId, itemId);
  }
}
