import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { FamilyTransfersController, TransfersController } from './ownership.controller.js';
import { OwnershipService } from './ownership.service.js';

@Module({
  imports: [MembersModule],
  controllers: [FamilyTransfersController, TransfersController],
  providers: [OwnershipService],
})
export class OwnershipModule {}
