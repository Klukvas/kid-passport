import { Module } from '@nestjs/common';
import { NoticesModule } from '../notices/notices.module.js';
import { FamilyNotifier } from './family-notifier.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { MembershipEnd } from './membership-end.js';

@Module({
  imports: [NoticesModule],
  controllers: [MembersController],
  providers: [MembersService, MembershipEnd, FamilyNotifier],
  exports: [FamilyNotifier],
})
export class MembersModule {}
