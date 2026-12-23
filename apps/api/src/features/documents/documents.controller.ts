import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  childItemParamsSchema,
  childParamsSchema,
  documentListParamsSchema,
  documentListQuerySchema,
  documentListSchema,
  documentSchema,
  updateDocumentSchema,
} from '@kp/shared';
import { type Request } from 'express';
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
import { DocumentsService } from './documents.service.js';

type ChildParams = z.output<typeof childParamsSchema>;
type ItemParams = z.output<typeof childItemParamsSchema>;

const ITEMS = 'children/:childId/documents';

@Controller('families/:familyId')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Policy('documents.read', { audit: 'documents' })
  @Get('documents')
  async list(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(documentListParamsSchema)) _: z.output<typeof documentListParamsSchema>,
    @Query(zod(documentListQuerySchema)) query: z.output<typeof documentListQuerySchema>,
  ) {
    return serialize(documentListSchema, await this.documents.list(familyId, userId, query));
  }

  @Policy('documents.read', { audit: 'documents' })
  @Get(`${ITEMS}/:itemId`)
  async read(
    @CurrentMembership() { familyId }: MembershipContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    return serialize(documentSchema, await this.documents.read({ familyId, childId }, itemId));
  }

  /** Multipart: the text parts first, then the file; validated as it arrives. */
  @Policy('documents.write', { plan: 'RW' })
  @Post(ITEMS)
  async upload(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Req() request: Request,
  ) {
    const document = await this.documents.upload({ familyId, childId }, userId, request);
    return serialize(documentSchema, document);
  }

  @Policy('documents.write', { plan: 'RW' })
  @Patch(`${ITEMS}/:itemId`)
  async update(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
    @Body(zod(updateDocumentSchema)) body: z.output<typeof updateDocumentSchema>,
  ) {
    const document = await this.documents.update({ familyId, childId }, userId, itemId, body);
    return serialize(documentSchema, document);
  }

  @Policy('documents.write', { plan: 'ANY' })
  @Delete(`${ITEMS}/:itemId`)
  @HttpCode(204)
  async remove(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() { userId }: AuthContext,
    @Param(zod(childItemParamsSchema)) { childId, itemId }: ItemParams,
  ) {
    await this.documents.remove({ familyId, childId }, userId, itemId);
  }
}
