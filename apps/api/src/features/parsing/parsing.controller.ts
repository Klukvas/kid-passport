import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  childItemParamsSchema,
  confirmParseSchema,
  familyParamsSchema,
  parseResultSchema,
  parsingStatusSchema,
  visitSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { Policy } from '../../core/authz/declarations.js';
import {
  CurrentAuth,
  CurrentMembership,
  type AuthContext,
  type MembershipContext,
} from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { ParsingService } from './parsing.service.js';

type ItemParams = z.output<typeof childItemParamsSchema>;

const ITEM = 'children/:childId/documents/:itemId/parse';

@Controller('families/:familyId')
export class ParsingController {
  constructor(private readonly parsing: ParsingService) {}

  @Policy('documents.parse')
  @Get('parsing')
  async status(@Param(zod(familyParamsSchema)) { familyId }: z.output<typeof familyParamsSchema>) {
    return serialize(parsingStatusSchema, await this.parsing.status(familyId));
  }

  /** The draft in the response is the only copy there is. */
  @Policy('documents.parse', { plan: 'ANY', feature: 'documentParsing' })
  @Post(ITEM)
  @HttpCode(200)
  async parse(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    const scope = { familyId: membership.familyId, childId };
    const result = await this.parsing.parse(scope, auth, membership, itemId);
    return serialize(parseResultSchema, result);
  }

  /** Repeating it returns the same visit; with other values it is refused. */
  @Policy('documents.parse', { plan: 'RW' })
  @Post(`${ITEM}/confirm`)
  @HttpCode(200)
  async confirm(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(confirmParseSchema)) body: z.output<typeof confirmParseSchema>,
  ) {
    const visit = await this.parsing.confirm({ familyId, childId }, userId, itemId, body);
    return serialize(visitSchema, visit);
  }
}
