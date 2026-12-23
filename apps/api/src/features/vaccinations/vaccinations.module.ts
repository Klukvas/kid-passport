import { Module } from '@nestjs/common';
import { ConsentsModule } from '../consents/consents.module.js';
import { VaccineData } from './vaccine-data.js';
import { CalendarsController, VaccinationsController } from './vaccinations.controller.js';
import { VaccinationsService } from './vaccinations.service.js';

@Module({
  imports: [ConsentsModule],
  controllers: [CalendarsController, VaccinationsController],
  providers: [VaccinationsService, VaccineData],
})
export class VaccinationsModule {}
