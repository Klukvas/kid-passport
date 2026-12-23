import { Module } from '@nestjs/common';
import { ConsentsModule } from '../consents/consents.module.js';
import { VisitData } from './visit-data.js';
import { VisitsController } from './visits.controller.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [ConsentsModule],
  controllers: [VisitsController],
  providers: [VisitsService, VisitData],
  exports: [VisitsService],
})
export class VisitsModule {}
