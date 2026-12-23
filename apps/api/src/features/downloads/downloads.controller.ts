import { Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { childItemParamsSchema, downloadTokenSchema } from '@kp/shared';
import { type Request, type Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { type z } from 'zod';
import { Policy, Public } from '../../core/authz/declarations.js';
import { ApiError } from '../../core/http/errors.js';
import {
  CurrentAuth,
  CurrentMembership,
  type AuthContext,
  type MembershipContext,
} from '../../core/http/request.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { contentDisposition } from './filename.js';
import { DownloadsService } from './downloads.service.js';

@Controller()
export class DownloadsController {
  constructor(private readonly downloads: DownloadsService) {}

  @Policy('documents.read', { plan: 'ANY' })
  @Post('families/:familyId/children/:childId/documents/:itemId/download-token')
  @HttpCode(200)
  async issue(
    @CurrentMembership() { familyId }: MembershipContext,
    @CurrentAuth() auth: AuthContext,
    @Param(zod(childItemParamsSchema))
    { childId, itemId }: z.output<typeof childItemParamsSchema>,
  ) {
    const issued = await this.downloads.issue({ familyId, childId }, auth, itemId);
    return serialize(downloadTokenSchema, issued);
  }

  /** `Range` is ignored: a token pays for one whole response. */
  @Public('the one-time token in the path is the credential')
  @Get('downloads/:token')
  async download(
    @Param('token') token: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // HEAD is routed here too and must not spend the token.
    if (request.method !== 'GET') throw new ApiError('NOT_FOUND');
    const file = await this.downloads.redeem(token);
    response.writeHead(200, {
      'Content-Type': file.mimeType,
      'Content-Length': file.size,
      'Content-Disposition': contentDisposition(file.title, file.mimeType),
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'Accept-Ranges': 'none',
    });
    // A failure half-way destroys the response, so the client sees an incomplete download.
    await pipeline(file.content, response).catch(() => response.destroy());
  }
}
