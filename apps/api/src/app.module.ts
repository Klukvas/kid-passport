import { Module, type DynamicModule } from '@nestjs/common';
import { type Env } from './core/config/env.js';
import { CoreModule } from './core/core.module.js';
import { AuthModule } from './features/auth/auth.module.js';
import { MeModule } from './features/me/me.module.js';
import { FamiliesModule } from './features/families/families.module.js';
import { ConsentsModule } from './features/consents/consents.module.js';
import { NoticesModule } from './features/notices/notices.module.js';
import { ChildrenModule } from './features/children/children.module.js';
import { HealthModule } from './features/health/health.module.js';
import { DoctorsModule } from './features/doctors/doctors.module.js';
import { VisitsModule } from './features/visits/visits.module.js';
import { EmergencyModule } from './features/emergency/emergency.module.js';
import { VaccinationsModule } from './features/vaccinations/vaccinations.module.js';
import { RemindersModule } from './features/reminders/reminders.module.js';
import { PushModule } from './features/push/push.module.js';
import { DocumentsModule } from './features/documents/documents.module.js';
import { DownloadsModule } from './features/downloads/downloads.module.js';
import { ParsingModule } from './features/parsing/parsing.module.js';
import { MembersModule } from './features/members/members.module.js';
import { InvitesModule } from './features/invites/invites.module.js';
import { OwnershipModule } from './features/ownership/ownership.module.js';
import { ChildLifecycleModule } from './features/child-lifecycle/child-lifecycle.module.js';
import { AuditModule } from './features/audit/audit.module.js';
import { SizesModule } from './features/sizes/sizes.module.js';
import { GiftsModule } from './features/gifts/gifts.module.js';
import { ActivitiesModule } from './features/activities/activities.module.js';
import { BillingModule } from './features/billing/billing.module.js';
import { ExportsModule } from './features/exports/exports.module.js';
import { DeletionModule } from './features/deletion/deletion.module.js';
import { RetentionModule } from './features/retention/retention.module.js';
import { PasskeysModule } from './features/passkeys/passkeys.module.js';

/** Every feature is imported here already, so a package changes only its own directory. */
const features = [
  AuthModule,
  MeModule,
  FamiliesModule,
  ConsentsModule,
  NoticesModule,
  // Before ChildrenModule: GET children/deleted must be matched before children/:childId.
  ChildLifecycleModule,
  ChildrenModule,
  HealthModule,
  DoctorsModule,
  VisitsModule,
  EmergencyModule,
  VaccinationsModule,
  RemindersModule,
  PushModule,
  DocumentsModule,
  DownloadsModule,
  ParsingModule,
  MembersModule,
  InvitesModule,
  OwnershipModule,
  AuditModule,
  SizesModule,
  GiftsModule,
  ActivitiesModule,
  BillingModule,
  ExportsModule,
  DeletionModule,
  RetentionModule,
  PasskeysModule,
];

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return { module: AppModule, imports: [CoreModule.forRoot(env), ...features] };
  }
}
