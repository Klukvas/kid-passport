import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import {
  childListSchema,
  childParamsSchema,
  childResponseSchemaFor,
  putBloodGroupSchema,
  putNotesSchema,
} from '@kp/shared';
import { type Request, type Response } from 'express';
import { pipeline } from 'node:stream/promises';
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
import { ChildrenService } from './children.service.js';
import { PhotoService } from './photo.service.js';

type ChildParams = z.output<typeof childParamsSchema>;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

@Controller('families/:familyId/children')
export class ChildrenController {
  constructor(
    private readonly children: ChildrenService,
    private readonly photos: PhotoService,
  ) {}

  @Policy('child.read')
  @Get()
  async list(@CurrentMembership() membership: MembershipContext, @CurrentAuth() auth: AuthContext) {
    const children = await this.children.list(membership, auth.userId);
    const schema = childResponseSchemaFor(membership.role);
    return serialize(childListSchema, {
      children: children.map((child) => serialize(schema, child)),
    });
  }

  @Policy('child.read')
  @Get(':childId')
  async read(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
  ) {
    const child = await this.children.read(membership, auth.userId, childId);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  /** Validated in the service: "today" depends on the time zone of the user. */
  @Policy('child.write', { plan: 'ANY' })
  @Post()
  async create(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ) {
    const child = await this.children.create(membership, auth.userId, body);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  @Policy('child.write', { plan: 'RW' })
  @Patch(':childId')
  async update(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body() body: unknown,
  ) {
    const child = await this.children.update(membership, auth.userId, childId, body);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  @Policy('health.write', { plan: 'ANY', safety: true })
  @Put(':childId/blood-group')
  async bloodGroup(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(putBloodGroupSchema)) { bloodGroup }: z.output<typeof putBloodGroupSchema>,
  ) {
    await this.children.setHealthField(
      membership,
      auth.userId,
      childId,
      'bloodGroupEnc',
      bloodGroup,
    );
    const child = await this.children.read(membership, auth.userId, childId);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  @Policy('health.write', { plan: 'RW' })
  @Put(':childId/notes')
  async notes(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Body(zod(putNotesSchema)) { notes }: z.output<typeof putNotesSchema>,
  ) {
    await this.children.setHealthField(membership, auth.userId, childId, 'notesEnc', notes);
    const child = await this.children.read(membership, auth.userId, childId);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  @Policy('child.read')
  @Get(':childId/photo')
  async photo(
    @CurrentMembership() membership: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Res() response: Response,
  ) {
    const photo = await this.photos.open(membership.familyId, childId);
    response.writeHead(200, {
      'Content-Type': photo.mimeType,
      'Content-Length': photo.size,
      'Content-Disposition': `inline; filename="photo.${EXTENSIONS[photo.mimeType] ?? 'bin'}"`,
      'Content-Security-Policy': 'sandbox',
    });
    // A failure half-way destroys the response, so the client sees an incomplete download.
    await pipeline(photo.content, response).catch(() => response.destroy());
  }

  @Policy('child.write', { plan: 'RW' })
  @Put(':childId/photo')
  async putPhoto(
    @CurrentMembership() membership: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @Req() request: Request,
  ) {
    await this.photos.replace(membership.familyId, childId, auth.userId, request);
    const child = await this.children.read(membership, auth.userId, childId);
    return serialize(childResponseSchemaFor(membership.role), child);
  }

  @Policy('child.write', { plan: 'ANY' })
  @Delete(':childId/photo')
  @HttpCode(204)
  async deletePhoto(
    @CurrentMembership() membership: MembershipContext,
    @Param(zod(childParamsSchema)) { childId }: ChildParams,
    @CurrentAuth() { userId }: AuthContext,
  ) {
    await this.photos.remove(membership.familyId, childId, userId);
  }
}
