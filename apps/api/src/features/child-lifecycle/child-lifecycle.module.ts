import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { LifecycleController } from './lifecycle.controller.js';
import { LifecycleService } from './lifecycle.service.js';

@Module({
  imports: [MembersModule],
  controllers: [LifecycleController],
  providers: [LifecycleService],
})
export class ChildLifecycleModule {}
