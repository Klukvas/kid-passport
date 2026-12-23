import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PushModule } from '../push/push.module.js';
import { ReminderData } from './reminder-data.js';
import { ReminderJobs } from './reminder-jobs.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';
import { ReplanInterceptor } from './replan.interceptor.js';

@Module({
  imports: [PushModule],
  controllers: [RemindersController],
  providers: [
    RemindersService,
    ReminderJobs,
    ReminderData,
    { provide: APP_INTERCEPTOR, useClass: ReplanInterceptor },
  ],
})
export class RemindersModule {}
