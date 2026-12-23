import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MembersModule } from '../members/members.module.js';
import { FamilyInvitesController, InvitesController } from './invites.controller.js';
import { InvitesService } from './invites.service.js';

@Module({
  imports: [AuthModule, MembersModule],
  controllers: [FamilyInvitesController, InvitesController],
  providers: [InvitesService],
})
export class InvitesModule {}
