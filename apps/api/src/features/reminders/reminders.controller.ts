import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  putReminderPreferencesSchema,
  reminderPreferencesSchema,
  upcomingRemindersSchema,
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
import { RemindersService } from './reminders.service.js';

@Controller('families/:familyId/reminders')
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Policy('reminders.own')
  @Get('preferences')
  async preferences(@CurrentMembership() { id, role }: MembershipContext) {
    const preferences = await this.reminders.preferences(id, role);
    return serialize(reminderPreferencesSchema, { preferences });
  }

  @Policy('reminders.own', { plan: 'ANY' })
  @Put('preferences')
  async setPreferences(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(putReminderPreferencesSchema)) body: z.output<typeof putReminderPreferencesSchema>,
  ) {
    const preferences = await this.reminders.setPreferences(familyId, userId, body.preferences);
    return serialize(reminderPreferencesSchema, { preferences });
  }

  @Policy('reminders.own')
  @Get('upcoming')
  async upcoming(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    const reminders = await this.reminders.upcoming(familyId, userId);
    return serialize(upcomingRemindersSchema, { reminders });
  }
}
