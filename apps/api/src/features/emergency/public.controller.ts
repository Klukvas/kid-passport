import { randomBytes } from 'node:crypto';
import { Controller, Get, Logger, Param, Query, Req, Res } from '@nestjs/common';
import { type Request, type Response } from 'express';
import { Public } from '../../core/authz/declarations.js';
import { describeError } from '../../core/logging/redact.js';
import { captureError } from '../../core/monitoring/monitoring.js';
import { cardPage, noticePage, pageLocale } from './page.js';
import { PublicService } from './public.service.js';

@Controller('e')
export class PublicController {
  private readonly logger = new Logger('Emergency');

  constructor(private readonly links: PublicService) {}

  /** HEAD comes here too; it sends no body and is not an opening. */
  @Public('the emergency page is opened from a QR code, without an account')
  @Get(':token')
  async page(
    @Param('token') token: string,
    @Query('lang') lang: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const locale = pageLocale(lang, request.headers['accept-language']);
    const nonce = randomBytes(16).toString('base64');
    const send = (status: number, html: string) => {
      const body = Buffer.from(html);
      // Not `send`: the page must not get an ETag.
      response.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Content-Language': locale,
        'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
        Vary: 'Accept-Language',
      });
      response.end(body);
    };
    const refuse = (retryAfter: number) => {
      response.setHeader('Retry-After', String(retryAfter));
      send(429, noticePage(locale, nonce, 'busy'));
    };
    try {
      const address = request.ip ?? '';
      const wait = await this.links.throttled('requests', address);
      if (wait !== null) return refuse(wait);
      const link = await this.links.find(token);
      if (!link) {
        // Only misses are counted here, after the lookup: a working link is never held back.
        const missWait = await this.links.throttled('unknown', address);
        if (missWait !== null) return refuse(missWait);
        return send(404, noticePage(locale, nonce, 'unavailable'));
      }
      const { card, timeZone } = await this.links.card(link);
      if (request.method !== 'HEAD') await this.links.recordOpening(link);
      send(200, cardPage(locale, nonce, card, timeZone));
    } catch (error) {
      this.logger.error(`request ${request.requestId}: ${describeError(error)}`);
      captureError(error, { requestId: request.requestId, route: '/e/:token' });
      send(500, noticePage(locale, nonce, 'error'));
    }
  }
}
