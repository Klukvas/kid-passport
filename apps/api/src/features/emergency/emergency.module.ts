import { Module } from '@nestjs/common';
import { PublicPagePrisma } from '../../core/prisma/prisma.service.js';
import { CardController } from './card.controller.js';
import { CardService } from './card.service.js';
import { ContactsController } from './contacts.controller.js';
import { ContactsService } from './contacts.service.js';
import { EmergencyData } from './emergency-data.js';
import { LinksController } from './links.controller.js';
import { LinksService } from './links.service.js';
import { PublicController } from './public.controller.js';
import { PublicService } from './public.service.js';

@Module({
  controllers: [ContactsController, CardController, LinksController, PublicController],
  providers: [
    ContactsService,
    CardService,
    LinksService,
    PublicService,
    PublicPagePrisma,
    EmergencyData,
  ],
})
export class EmergencyModule {}
