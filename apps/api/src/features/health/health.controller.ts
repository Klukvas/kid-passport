import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  childItemParamsSchema,
  childParamsSchema,
  allergyListSchema,
  allergySchema,
  conditionListSchema,
  conditionSchema,
  createAllergySchema,
  createConditionSchema,
  createMedicationSchema,
  medicationListSchema,
  medicationSchema,
  updateAllergySchema,
  updateConditionSchema,
  updateMedicationSchema,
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
import { HealthItemsService } from './health-items.service.js';

type ChildParams = z.output<typeof childParamsSchema>;
type ItemParams = z.output<typeof childItemParamsSchema>;

@Controller('families/:familyId/children/:childId/allergies')
export class AllergiesController {
  constructor(private readonly items: HealthItemsService) {}

  @Policy('allergies.read', { audit: 'allergies' })
  @Get()
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const allergies = await this.items.list('allergies', { familyId, childId });
    return serialize(allergyListSchema, { allergies } as z.input<typeof allergyListSchema>);
  }

  @Policy('allergies.write', { plan: 'ANY', safety: true })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createAllergySchema)) body: z.output<typeof createAllergySchema>,
  ) {
    const item = await this.items.create('allergies', { familyId, childId }, userId, body);
    return serialize(allergySchema, item as z.input<typeof allergySchema>);
  }

  @Policy('allergies.write', { plan: 'ANY', safety: true })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateAllergySchema)) body: z.output<typeof updateAllergySchema>,
  ) {
    const item = await this.items.update('allergies', { familyId, childId }, userId, itemId, body);
    return serialize(allergySchema, item as z.input<typeof allergySchema>);
  }

  @Policy('allergies.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.items.remove('allergies', { familyId, childId }, userId, itemId);
  }
}

@Controller('families/:familyId/children/:childId/medications')
export class MedicationsController {
  constructor(private readonly items: HealthItemsService) {}

  @Policy('health.read', { audit: 'medications' })
  @Get()
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const medications = await this.items.list('medications', { familyId, childId });
    return serialize(medicationListSchema, { medications } as z.input<typeof medicationListSchema>);
  }

  @Policy('health.write', { plan: 'ANY', safety: true })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createMedicationSchema)) body: z.output<typeof createMedicationSchema>,
  ) {
    const item = await this.items.create('medications', { familyId, childId }, userId, body);
    return serialize(medicationSchema, item as z.input<typeof medicationSchema>);
  }

  @Policy('health.write', { plan: 'ANY', safety: true })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateMedicationSchema)) body: z.output<typeof updateMedicationSchema>,
  ) {
    const item = await this.items.update(
      'medications',
      { familyId, childId },
      userId,
      itemId,
      body,
    );
    return serialize(medicationSchema, item as z.input<typeof medicationSchema>);
  }

  @Policy('health.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.items.remove('medications', { familyId, childId }, userId, itemId);
  }
}

@Controller('families/:familyId/children/:childId/conditions')
export class ConditionsController {
  constructor(private readonly items: HealthItemsService) {}

  @Policy('health.read', { audit: 'conditions' })
  @Get()
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const conditions = await this.items.list('conditions', { familyId, childId });
    return serialize(conditionListSchema, { conditions } as z.input<typeof conditionListSchema>);
  }

  @Policy('health.write', { plan: 'RW' })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createConditionSchema)) body: z.output<typeof createConditionSchema>,
  ) {
    const item = await this.items.create('conditions', { familyId, childId }, userId, body);
    return serialize(conditionSchema, item as z.input<typeof conditionSchema>);
  }

  @Policy('health.write', { plan: 'RW' })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateConditionSchema)) body: z.output<typeof updateConditionSchema>,
  ) {
    const item = await this.items.update('conditions', { familyId, childId }, userId, itemId, body);
    return serialize(conditionSchema, item as z.input<typeof conditionSchema>);
  }

  @Policy('health.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.items.remove('conditions', { familyId, childId }, userId, itemId);
  }
}
