import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  contactListSchema,
  contactSchema,
  createContactSchema,
  familyItemParamsSchema,
  updateContactSchema,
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
import { ContactsService } from './contacts.service.js';

type ItemParams = z.output<typeof familyItemParamsSchema>;

@Controller('families/:familyId/emergency-contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Policy('contacts.read')
  @Get()
  async list(@CurrentMembership() { familyId }: MembershipContext) {
    return serialize(contactListSchema, { contacts: await this.contacts.list(familyId) });
  }

  @Policy('contacts.write', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(createContactSchema)) body: z.output<typeof createContactSchema>,
  ) {
    return serialize(contactSchema, await this.contacts.create(familyId, userId, body));
  }

  @Policy('contacts.write', { plan: 'ANY' })
  @Patch(':itemId')
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @CurrentAuth() { userId }: AuthContext,
    @Body(zod(updateContactSchema)) body: z.output<typeof updateContactSchema>,
  ) {
    return serialize(contactSchema, await this.contacts.update(familyId, userId, itemId, body));
  }

  @Policy('contacts.write', { plan: 'ANY' })
  @Delete(':itemId')
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(familyItemParamsSchema)) { itemId }: ItemParams,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    await this.contacts.remove(familyId, userId, itemId);
  }
}
