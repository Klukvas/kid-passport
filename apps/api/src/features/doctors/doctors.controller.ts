import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  createDoctorSchema,
  doctorListSchema,
  doctorSchema,
  familyItemParamsSchema,
  updateDoctorSchema,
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
import { DoctorsService } from './doctors.service.js';

type ItemParams = z.output<typeof familyItemParamsSchema>;

@Controller('families/:familyId/doctors')
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Policy('doctors.read', { audit: 'doctors' })
  @Get()
  async list(@CurrentMembership() { familyId }: MembershipContext) {
    return serialize(doctorListSchema, { doctors: await this.doctors.list(familyId) });
  }

  @Policy('doctors.write', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(createDoctorSchema)) body: z.output<typeof createDoctorSchema>,
  ) {
    return serialize(doctorSchema, await this.doctors.create(familyId, userId, body));
  }

  @Policy('doctors.write', { plan: 'ANY' })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(updateDoctorSchema)) body: z.output<typeof updateDoctorSchema>,
  ) {
    return serialize(doctorSchema, await this.doctors.update(familyId, userId, itemId, body));
  }

  /** A doctor that visits refer to is only hidden, so that the history keeps the name. */
  @Policy('doctors.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    await this.doctors.remove(familyId, userId, itemId);
  }
}
