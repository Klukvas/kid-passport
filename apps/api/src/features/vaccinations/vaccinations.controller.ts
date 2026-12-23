import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  bulkVaccineRecordsSchema,
  calendarListSchema,
  childItemParamsSchema,
  childParamsSchema,
  createVaccineRecordSchema,
  emptySchema,
  putVaccinationCalendarSchema,
  updateVaccineRecordSchema,
  vaccinationsSchema,
  vaccineRecordListSchema,
  vaccineRecordSchema,
} from '@kp/shared';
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
import { VaccinationsService } from './vaccinations.service.js';

type ChildParams = z.output<typeof childParamsSchema>;
type ItemParams = z.output<typeof childItemParamsSchema>;

@Controller('calendars')
export class CalendarsController {
  constructor(private readonly vaccinations: VaccinationsService) {}

  @Authenticated()
  @Get()
  list() {
    return serialize(calendarListSchema, { calendars: this.vaccinations.calendars() });
  }
}

@Controller('families/:familyId/children/:childId/vaccinations')
export class VaccinationsController {
  constructor(private readonly vaccinations: VaccinationsService) {}

  @Policy('vaccinations.read', { audit: 'vaccinations' })
  @Get()
  async read(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const view = await this.vaccinations.read({ familyId, childId }, userId);
    return serialize(vaccinationsSchema, view);
  }

  @Policy('vaccinations.write', { plan: 'RW' })
  @Put('calendar')
  async setCalendar(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(putVaccinationCalendarSchema)) body: z.output<typeof putVaccinationCalendarSchema>,
  ) {
    await this.vaccinations.setCalendar({ familyId, childId }, userId, body);
    return serialize(emptySchema, {});
  }

  @Policy('vaccinations.write', { plan: 'RW' })
  @Post('records')
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(createVaccineRecordSchema)) body: z.output<typeof createVaccineRecordSchema>,
  ) {
    const record = await this.vaccinations.create({ familyId, childId }, userId, body);
    return serialize(vaccineRecordSchema, record);
  }

  @Policy('vaccinations.write', { plan: 'RW' })
  @Post('records/bulk')
  async bulk(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(bulkVaccineRecordsSchema)) body: z.output<typeof bulkVaccineRecordsSchema>,
  ) {
    const records = await this.vaccinations.bulk({ familyId, childId }, userId, body);
    return serialize(vaccineRecordListSchema, { records });
  }

  @Policy('vaccinations.write', { plan: 'RW' })
  @Patch('records/:itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateVaccineRecordSchema)) body: z.output<typeof updateVaccineRecordSchema>,
  ) {
    const record = await this.vaccinations.update({ familyId, childId }, userId, itemId, body);
    return serialize(vaccineRecordSchema, record);
  }

  @Policy('vaccinations.write', { plan: 'ANY' })
  @Delete('records/:itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.vaccinations.remove({ familyId, childId }, userId, itemId);
  }
}
