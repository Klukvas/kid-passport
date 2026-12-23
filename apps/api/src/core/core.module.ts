import { fileURLToPath } from 'node:url';
import { Global, Module, type DynamicModule, type Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';
import { AuditService } from './audit/audit.service.js';
import { Csrf } from './auth/csrf.js';
import { SessionAuth } from './auth/session-auth.service.js';
import { AccessHeader } from './authz/access-header.service.js';
import { PlanService } from './authz/plan.service.js';
import { PolicyGuard } from './authz/policy.guard.js';
import { ENV, type Env } from './config/env.js';
import { AppHmac } from './crypto/app-hmac.js';
import { FamilyCryptoService } from './crypto/family-crypto.service.js';
import { HealthController } from './health/health.controller.js';
import { TestMailboxController } from './health/test-mailbox.controller.js';
import { ErrorFilter } from './http/error.filter.js';
import { ResponseInterceptor } from './http/response.interceptor.js';
import { JobRunner } from './jobs/job-runner.js';
import { JobsService } from './jobs/jobs.service.js';
import { FakeMail, MAIL, ResendMail, type MailProvider } from './mail/mail.js';
import { PrismaService } from './prisma/prisma.service.js';
import { disabled } from './providers/select.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import {
  ChildPurger,
  ConsentEraser,
  ConsentReassigner,
  MembershipEnded,
} from './registries/registries.js';
import { FsStorage } from './storage/fs-storage.js';
import { S3Storage } from './storage/s3-storage.js';
import { STORAGE, type Storage } from './storage/storage.js';

// Same depth from src/core and dist/core.
const DEFAULT_STORAGE = fileURLToPath(new URL('../../../../.data/storage', import.meta.url));

function mail(env: Env): MailProvider {
  if (env.mailProvider === 'resend') return new ResendMail(env.RESEND_API_KEY!, env.MAIL_FROM!);
  if (env.mailProvider === 'disabled') return disabled<MailProvider>(['send']);
  return new FakeMail();
}

function storage(env: Env): Storage {
  if (env.storageProvider === 'fs') return new FsStorage(env.STORAGE_FS_PATH ?? DEFAULT_STORAGE);
  return new S3Storage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION!,
    bucket: env.S3_BUCKET!,
    accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true' || env.S3_FORCE_PATH_STYLE === '1',
  });
}

const services = [
  PrismaService,
  AppHmac,
  FamilyCryptoService,
  SessionAuth,
  Csrf,
  AccessHeader,
  PlanService,
  AuditService,
  RateLimiter,
  JobsService,
  JobRunner,
  ConsentEraser,
  ConsentReassigner,
  ChildPurger,
  MembershipEnded,
];

@Global()
@Module({})
export class CoreModule {
  static forRoot(env: Env): DynamicModule {
    const bound: Provider[] = [
      { provide: ENV, useValue: env },
      { provide: MAIL, useFactory: () => mail(env) },
      { provide: STORAGE, useFactory: () => storage(env) },
    ];
    return {
      module: CoreModule,
      imports: [DiscoveryModule],
      controllers: [HealthController, ...(env.NODE_ENV === 'test' ? [TestMailboxController] : [])],
      providers: [
        ...bound,
        ...services,
        { provide: APP_GUARD, useClass: PolicyGuard },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
      exports: [ENV, MAIL, STORAGE, ...services],
    };
  }
}
