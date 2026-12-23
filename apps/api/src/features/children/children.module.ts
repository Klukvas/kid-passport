import { Module } from '@nestjs/common';
import { ConsentsModule } from '../consents/consents.module.js';
import { ChildData } from './child-data.js';
import { ChildrenController } from './children.controller.js';
import { ChildrenService } from './children.service.js';
import { FileCleanup } from './file-cleanup.js';
import { PhotoService } from './photo.service.js';

@Module({
  imports: [ConsentsModule],
  controllers: [ChildrenController],
  providers: [ChildrenService, PhotoService, FileCleanup, ChildData],
  // Documents share the one handler of `files.delete`.
  exports: [FileCleanup],
})
export class ChildrenModule {}
