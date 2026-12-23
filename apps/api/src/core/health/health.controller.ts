import { Controller, Get } from '@nestjs/common';
import { healthResponseSchema, readyResponseSchema } from '@kp/shared';
import { Public } from '../authz/declarations.js';
import { ApiError } from '../http/errors.js';
import { serialize } from '../http/serialize.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Controller()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public('liveness probe without data')
  @Get('health')
  health() {
    return serialize(healthResponseSchema, { status: 'ok' });
  }

  @Public('readiness probe without data')
  @Get('ready')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ApiError('PROVIDER_UNAVAILABLE');
    }
    return serialize(readyResponseSchema, { status: 'ok' });
  }
}
