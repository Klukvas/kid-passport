import { Module } from '@nestjs/common';
import { ConsentsModule } from '../consents/consents.module.js';
import { HealthData } from './health-data.js';
import {
  AllergiesController,
  ConditionsController,
  MedicationsController,
} from './health.controller.js';
import { HealthItemsService } from './health-items.service.js';

@Module({
  imports: [ConsentsModule],
  controllers: [AllergiesController, MedicationsController, ConditionsController],
  providers: [HealthItemsService, HealthData],
})
export class HealthModule {}
