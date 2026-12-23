import { Controller, Get, Param, Query } from '@nestjs/common';
import { auditPageSchema, auditQuerySchema, familyParamsSchema } from '@kp/shared';
import { type z } from 'zod';
import { Policy } from '../../core/authz/declarations.js';
import { serialize } from '../../core/http/serialize.js';
import { zod } from '../../core/http/zod.pipe.js';
import { AuditLogService } from './audit-log.service.js';

@Controller('families/:familyId/audit')
export class AuditLogController {
  constructor(private readonly log: AuditLogService) {}

  @Policy('audit.read')
  @Get()
  async list(
    @Param(zod(familyParamsSchema)) { familyId }: z.output<typeof familyParamsSchema>,
    @Query(zod(auditQuerySchema)) { cursor }: z.output<typeof auditQuerySchema>,
  ) {
    return serialize(auditPageSchema, await this.log.page(familyId, cursor));
  }
}
