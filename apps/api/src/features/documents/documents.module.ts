import { Module } from '@nestjs/common';
import { ChildrenModule } from '../children/children.module.js';
import { ConsentsModule } from '../consents/consents.module.js';
import { DocumentData } from './document-data.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [ChildrenModule, ConsentsModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, DocumentData],
})
export class DocumentsModule {}
