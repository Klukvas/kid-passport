import { Controller, Get, Param } from '@nestjs/common';
import { childParamsSchema, emergencyCardSchemaFor } from '@kp/shared';
import { type z } from 'zod';
import { Policy } from '../../core/authz/declarations.js';
import { CurrentMembership, type MembershipContext } from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { CardService } from './card.service.js';

@Controller('families/:familyId/children/:childId/emergency-card')
export class CardController {
  constructor(private readonly cards: CardService) {}

  @Policy('emergencyCard.read', { audit: 'emergencyCard' })
  @Get()
  async read(
    @CurrentMembership() membership: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: z.output<typeof childParamsSchema>,
  ) {
    const card = await this.cards.read(membership, childId);
    return serialize(emergencyCardSchemaFor(membership.role), card);
  }
}
