-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('uk', 'pl', 'en');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('PARENT', 'RELATIVE', 'NANNY');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'REMOVED', 'LEFT');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('MOBILE', 'WEB');

-- CreateEnum
CREATE TYPE "FamilyStatus" AS ENUM ('ACTIVE', 'DELETION_PENDING', 'PURGING');

-- CreateEnum
CREATE TYPE "ChildStatus" AS ENUM ('ACTIVE', 'ARCHIVED', 'DELETION_PENDING', 'PURGING');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PENDING', 'COMPLETED', 'OBJECTED', 'CANCELED');

-- CreateEnum
CREATE TYPE "TransferKind" AS ENUM ('DIRECT', 'RECOVERY');

-- CreateEnum
CREATE TYPE "CalendarCountry" AS ENUM ('UA', 'PL');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('FEMALE', 'MALE');

-- CreateEnum
CREATE TYPE "ConsentKind" AS ENUM ('HEALTH_DATA', 'DOCUMENTS', 'DOCUMENT_PARSING');

-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('BIRTH_CERTIFICATE', 'MEDICAL_CERTIFICATE', 'MEDICAL_REPORT', 'INSURANCE', 'VACCINATION', 'OTHER');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('UPLOADING', 'READY', 'DELETING');

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('DOCUMENT', 'CHILD_PHOTO', 'EXPORT');

-- CreateEnum
CREATE TYPE "GiftStatus" AS ENUM ('NEEDED', 'OWNED');

-- CreateEnum
CREATE TYPE "SizeKind" AS ENUM ('HEIGHT', 'WEIGHT', 'CLOTHES', 'SHOES');

-- CreateEnum
CREATE TYPE "ReminderKind" AS ENUM ('VISIT', 'VACCINATION', 'CHECKUP');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ReminderStage" AS ENUM ('START', 'END');

-- CreateEnum
CREATE TYPE "BillingProvider" AS ENUM ('CREEM', 'REVENUECAT');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'CANCEL_SCHEDULED', 'PAST_DUE', 'PAUSED', 'ENDED');

-- CreateEnum
CREATE TYPE "BillingPeriod" AS ENUM ('MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'READY', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ExportReason" AS ENUM ('REQUESTED', 'PARENT_REMOVED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('READY', 'DONE', 'DEAD');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('SECTION_VIEWED', 'DOCUMENT_DOWNLOADED', 'DOCUMENT_PARSED', 'EXPORT_REQUESTED', 'EXPORT_DOWNLOADED', 'MEMBER_INVITED', 'INVITE_REVOKED', 'MEMBER_JOINED', 'MEMBER_REMOVED', 'MEMBER_LEFT', 'ROLE_CHANGED', 'ACCESS_EXTENDED', 'OWNERSHIP_REQUESTED', 'OWNERSHIP_OBJECTED', 'OWNERSHIP_TRANSFERRED', 'EMERGENCY_LINK_CREATED', 'EMERGENCY_LINK_REVOKED', 'EMERGENCY_LINK_OPENED', 'CONSENT_GRANTED', 'CONSENT_WITHDRAWN', 'CHILD_DELETED', 'CHILD_RESTORED', 'CHILD_ARCHIVED', 'FAMILY_DELETION_REQUESTED', 'FAMILY_DELETION_CANCELED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'uk',
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Kyiv',
    "reminderTime" TEXT NOT NULL DEFAULT '09:00',
    "marketingOptInAt" TIMESTAMPTZ(3),
    "deletionRequestedAt" TIMESTAMPTZ(3),
    "purgingAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_challenges" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" BYTEA NOT NULL,
    "codeLength" INTEGER NOT NULL DEFAULT 6,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_throttles" (
    "emailKey" BYTEA NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "longCodesUntil" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "login_throttles_pkey" PRIMARY KEY ("emailKey")
);

-- CreateTable
CREATE TABLE "passkey_credentials" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "credentialId" BYTEA NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL DEFAULT 0,
    "transports" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3),

    CONSTRAINT "passkey_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passkey_challenges" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "challenge" BYTEA NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "passkey_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "SessionKind" NOT NULL,
    "accessHash" BYTEA NOT NULL,
    "accessExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "deviceLabel" TEXT,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "parentId" UUID,
    "usedAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "supersededAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "expoPushToken" TEXT,
    "pushFailedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "key" TEXT NOT NULL,
    "hits" TIMESTAMPTZ(3)[],
    "allowed" BOOLEAN NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "families" (
    "id" UUID NOT NULL,
    "nameEnc" BYTEA,
    "status" "FamilyStatus" NOT NULL DEFAULT 'ACTIVE',
    "billingRef" UUID NOT NULL,
    "activeChildId" UUID,
    "activeChildChangedAt" TIMESTAMPTZ(3),
    "storageBytes" BIGINT NOT NULL DEFAULT 0,
    "deletionRequestedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_keys" (
    "familyId" UUID NOT NULL,
    "masterKeyId" TEXT NOT NULL,
    "wrappedDek" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rewrappedAt" TIMESTAMPTZ(3),

    CONSTRAINT "family_keys_pkey" PRIMARY KEY ("familyId")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "isOwner" BOOLEAN NOT NULL DEFAULT false,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "displayNameEnc" BYTEA,
    "expiresAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "endedAt" TIMESTAMPTZ(3),
    "exportUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invites" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "accessExpiresAt" TIMESTAMPTZ(3),
    "tokenHash" BYTEA NOT NULL,
    "codeHash" BYTEA NOT NULL,
    "labelEnc" BYTEA,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ownership_transfers" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "fromMembershipId" UUID NOT NULL,
    "toMembershipId" UUID NOT NULL,
    "kind" "TransferKind" NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'PENDING',
    "objectionTokenHash" BYTEA,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownership_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "ConsentKind" NOT NULL,
    "textVersion" TEXT NOT NULL,
    "locale" "Locale" NOT NULL,
    "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMPTZ(3),

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID,
    "actorUserId" UUID,
    "actorRole" "Role",
    "action" "AuditAction" NOT NULL,
    "target" TEXT,
    "targetId" UUID,
    "metadata" JSONB,
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "children" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "firstNameEnc" BYTEA NOT NULL,
    "lastNameEnc" BYTEA,
    "birthDate" DATE NOT NULL,
    "bloodGroupEnc" BYTEA,
    "bloodConsentUserId" UUID,
    "bloodGroupSetAt" TIMESTAMPTZ(3),
    "notesEnc" BYTEA,
    "notesConsentUserId" UUID,
    "notesSetAt" TIMESTAMPTZ(3),
    "photoFileId" UUID,
    "calendarCountry" "CalendarCountry",
    "calendarVersion" TEXT,
    "calendarVariant" TEXT,
    "sex" "Sex",
    "status" "ChildStatus" NOT NULL DEFAULT 'ACTIVE',
    "deletionRequestedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "adultNoticeAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "children_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_contacts" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID,
    "nameEnc" BYTEA NOT NULL,
    "relationKey" TEXT NOT NULL,
    "phoneEnc" BYTEA NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "emergency_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctors" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "nameEnc" BYTEA NOT NULL,
    "specialtyEnc" BYTEA,
    "clinicEnc" BYTEA,
    "phoneEnc" BYTEA,
    "addressEnc" BYTEA,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "doctorId" UUID,
    "visitOn" DATE NOT NULL,
    "visitTime" TEXT,
    "reasonEnc" BYTEA,
    "prescriptionsEnc" BYTEA,
    "nextVisitOn" DATE,
    "nextVisitTime" TEXT,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_documents" (
    "visitId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "childId" UUID NOT NULL,

    CONSTRAINT "visit_documents_pkey" PRIMARY KEY ("visitId","documentId")
);

-- CreateTable
CREATE TABLE "allergies" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "allergenEnc" BYTEA NOT NULL,
    "reactionEnc" BYTEA,
    "actionEnc" BYTEA,
    "position" INTEGER NOT NULL DEFAULT 0,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "allergies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medications" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "nameEnc" BYTEA NOT NULL,
    "dosageEnc" BYTEA,
    "noteEnc" BYTEA,
    "position" INTEGER NOT NULL DEFAULT 0,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_conditions" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "textEnc" BYTEA NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "health_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_links" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "tokenEnc" BYTEA NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMPTZ(3),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vaccine_records" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "kind" "ReminderKind" NOT NULL DEFAULT 'VACCINATION',
    "doseKey" TEXT,
    "customNameEnc" BYTEA,
    "doneOn" DATE,
    "noteEnc" BYTEA,
    "documentId" UUID,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vaccine_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_preferences" (
    "membershipId" UUID NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "leadDays" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "reminder_preferences_pkey" PRIMARY KEY ("membershipId","kind")
);

-- CreateTable
CREATE TABLE "reminder_deliveries" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "occurrence" TEXT NOT NULL,
    "scheduledFor" TIMESTAMPTZ(3) NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'SENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "ticketId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_delivery_doses" (
    "userId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "doseKey" TEXT NOT NULL,
    "stage" "ReminderStage" NOT NULL,
    "deliveryId" UUID NOT NULL,

    CONSTRAINT "reminder_delivery_doses_pkey" PRIMARY KEY ("userId","childId","doseKey","stage")
);

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "familyId" UUID,
    "kind" TEXT NOT NULL,
    "params" JSONB,
    "dedupeKey" TEXT NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "status" "FileStatus" NOT NULL DEFAULT 'UPLOADING',
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "plainSize" BIGINT NOT NULL DEFAULT 0,
    "cipherSize" BIGINT NOT NULL DEFAULT 0,
    "salt" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "titleEnc" BYTEA NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "documentOn" DATE,
    "consentUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "download_tokens" (
    "id" UUID NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "fileId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "download_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parse_usage" (
    "familyId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "parse_usage_pkey" PRIMARY KEY ("familyId","month")
);

-- CreateTable
CREATE TABLE "size_entries" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "kind" "SizeKind" NOT NULL,
    "valueEnc" BYTEA NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "size_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_items" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "titleEnc" BYTEA NOT NULL,
    "noteEnc" BYTEA,
    "urlEnc" BYTEA,
    "status" "GiftStatus" NOT NULL DEFAULT 'NEEDED',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gift_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_reservations" (
    "giftId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gift_reservations_pkey" PRIMARY KEY ("giftId")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "titleEnc" BYTEA NOT NULL,
    "addressEnc" BYTEA,
    "coachNameEnc" BYTEA,
    "coachPhoneEnc" BYTEA,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "externalSubscriptionId" TEXT,
    "subjectRef" TEXT,
    "externalTransactionId" TEXT,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "payload" JSONB NOT NULL,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "ignoredReason" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMPTZ(3),

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_intents" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "externalCheckoutId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "billing_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "externalSubscriptionId" TEXT NOT NULL,
    "externalCustomerId" TEXT,
    "planKey" TEXT NOT NULL,
    "period" "BillingPeriod",
    "status" "SubscriptionStatus" NOT NULL,
    "currentPeriodEnd" TIMESTAMPTZ(3),
    "accessUntil" TIMESTAMPTZ(3),
    "purchaserUserId" UUID,
    "lastEventAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_entitlements" (
    "familyId" UUID NOT NULL,
    "planKey" TEXT NOT NULL,
    "accessUntil" TIMESTAMPTZ(3),
    "doubleSubscription" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "family_entitlements_pkey" PRIMARY KEY ("familyId")
);

-- CreateTable
CREATE TABLE "export_requests" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "requestedBy" UUID NOT NULL,
    "reason" "ExportReason" NOT NULL DEFAULT 'REQUESTED',
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "childId" UUID,
    "fileId" UUID,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "export_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deletion_tombstones" (
    "entityId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "purgedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deletion_tombstones_pkey" PRIMARY KEY ("entityId")
);

-- CreateTable
CREATE TABLE "external_cancellations" (
    "id" UUID NOT NULL,
    "provider" "BillingProvider" NOT NULL,
    "externalSubscriptionId" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'READY',
    "runAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lockToken" UUID,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_deletionRequestedAt_idx" ON "users"("deletionRequestedAt");

-- CreateIndex
CREATE INDEX "login_challenges_email_createdAt_idx" ON "login_challenges"("email", "createdAt");

-- CreateIndex
CREATE INDEX "login_challenges_expiresAt_idx" ON "login_challenges"("expiresAt");

-- CreateIndex
CREATE INDEX "login_throttles_updatedAt_idx" ON "login_throttles"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "passkey_credentials_credentialId_key" ON "passkey_credentials"("credentialId");

-- CreateIndex
CREATE INDEX "passkey_credentials_userId_idx" ON "passkey_credentials"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "passkey_challenges_challenge_key" ON "passkey_challenges"("challenge");

-- CreateIndex
CREATE INDEX "passkey_challenges_expiresAt_idx" ON "passkey_challenges"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_accessHash_key" ON "sessions"("accessHash");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_sessionId_idx" ON "refresh_tokens"("sessionId");

-- CreateIndex
CREATE INDEX "refresh_tokens_parentId_idx" ON "refresh_tokens"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "devices_expoPushToken_key" ON "devices"("expoPushToken");

-- CreateIndex
CREATE INDEX "devices_userId_idx" ON "devices"("userId");

-- CreateIndex
CREATE INDEX "devices_sessionId_idx" ON "devices"("sessionId");

-- CreateIndex
CREATE INDEX "rate_limit_buckets_expiresAt_idx" ON "rate_limit_buckets"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "families_billingRef_key" ON "families"("billingRef");

-- CreateIndex
CREATE INDEX "families_status_deletionRequestedAt_idx" ON "families"("status", "deletionRequestedAt");

-- CreateIndex
CREATE INDEX "family_keys_masterKeyId_idx" ON "family_keys"("masterKeyId");

-- CreateIndex
CREATE INDEX "memberships_userId_status_idx" ON "memberships"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_familyId_userId_key" ON "memberships"("familyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_id_familyId_key" ON "memberships"("id", "familyId");

-- CreateIndex
CREATE UNIQUE INDEX "invites_tokenHash_key" ON "invites"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "invites_codeHash_key" ON "invites"("codeHash");

-- CreateIndex
CREATE INDEX "invites_familyId_idx" ON "invites"("familyId");

-- CreateIndex
CREATE INDEX "invites_expiresAt_idx" ON "invites"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ownership_transfers_objectionTokenHash_key" ON "ownership_transfers"("objectionTokenHash");

-- CreateIndex
CREATE INDEX "ownership_transfers_familyId_idx" ON "ownership_transfers"("familyId");

-- CreateIndex
CREATE INDEX "ownership_transfers_status_effectiveAt_idx" ON "ownership_transfers"("status", "effectiveAt");

-- CreateIndex
CREATE INDEX "consents_familyId_userId_kind_idx" ON "consents"("familyId", "userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "audit_log_dedupeKey_key" ON "audit_log"("dedupeKey");

-- CreateIndex
CREATE INDEX "audit_log_familyId_id_idx" ON "audit_log"("familyId", "id" DESC);

-- CreateIndex
CREATE INDEX "audit_log_createdAt_idx" ON "audit_log"("createdAt");

-- CreateIndex
CREATE INDEX "children_familyId_status_idx" ON "children"("familyId", "status");

-- CreateIndex
CREATE INDEX "children_birthDate_idx" ON "children"("birthDate");

-- CreateIndex
CREATE INDEX "children_status_deletionRequestedAt_idx" ON "children"("status", "deletionRequestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "children_id_familyId_key" ON "children"("id", "familyId");

-- CreateIndex
CREATE UNIQUE INDEX "children_photoFileId_familyId_key" ON "children"("photoFileId", "familyId");

-- CreateIndex
CREATE INDEX "emergency_contacts_familyId_idx" ON "emergency_contacts"("familyId");

-- CreateIndex
CREATE INDEX "doctors_familyId_idx" ON "doctors"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "doctors_id_familyId_key" ON "doctors"("id", "familyId");

-- CreateIndex
CREATE INDEX "visits_familyId_childId_visitOn_idx" ON "visits"("familyId", "childId", "visitOn");

-- CreateIndex
CREATE INDEX "visits_visitOn_idx" ON "visits"("visitOn");

-- CreateIndex
CREATE INDEX "visits_nextVisitOn_idx" ON "visits"("nextVisitOn");

-- CreateIndex
CREATE INDEX "visits_familyId_consentUserId_idx" ON "visits"("familyId", "consentUserId");

-- CreateIndex
CREATE UNIQUE INDEX "visits_id_childId_key" ON "visits"("id", "childId");

-- CreateIndex
CREATE INDEX "visit_documents_documentId_idx" ON "visit_documents"("documentId");

-- CreateIndex
CREATE INDEX "allergies_familyId_childId_idx" ON "allergies"("familyId", "childId");

-- CreateIndex
CREATE INDEX "allergies_familyId_consentUserId_idx" ON "allergies"("familyId", "consentUserId");

-- CreateIndex
CREATE INDEX "medications_familyId_childId_idx" ON "medications"("familyId", "childId");

-- CreateIndex
CREATE INDEX "medications_familyId_consentUserId_idx" ON "medications"("familyId", "consentUserId");

-- CreateIndex
CREATE INDEX "health_conditions_familyId_childId_idx" ON "health_conditions"("familyId", "childId");

-- CreateIndex
CREATE INDEX "health_conditions_familyId_consentUserId_idx" ON "health_conditions"("familyId", "consentUserId");

-- CreateIndex
CREATE UNIQUE INDEX "emergency_links_tokenHash_key" ON "emergency_links"("tokenHash");

-- CreateIndex
CREATE INDEX "emergency_links_familyId_childId_idx" ON "emergency_links"("familyId", "childId");

-- CreateIndex
CREATE INDEX "emergency_links_expiresAt_idx" ON "emergency_links"("expiresAt");

-- CreateIndex
CREATE INDEX "vaccine_records_familyId_childId_idx" ON "vaccine_records"("familyId", "childId");

-- CreateIndex
CREATE INDEX "vaccine_records_familyId_consentUserId_idx" ON "vaccine_records"("familyId", "consentUserId");

-- CreateIndex
CREATE UNIQUE INDEX "vaccine_records_childId_doseKey_key" ON "vaccine_records"("childId", "doseKey");

-- CreateIndex
CREATE INDEX "reminder_deliveries_familyId_idx" ON "reminder_deliveries"("familyId");

-- CreateIndex
CREATE INDEX "reminder_deliveries_createdAt_idx" ON "reminder_deliveries"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_deliveries_userId_occurrence_key" ON "reminder_deliveries"("userId", "occurrence");

-- CreateIndex
CREATE INDEX "reminder_delivery_doses_deliveryId_idx" ON "reminder_delivery_doses"("deliveryId");

-- CreateIndex
CREATE UNIQUE INDEX "notices_dedupeKey_key" ON "notices"("dedupeKey");

-- CreateIndex
CREATE INDEX "notices_userId_createdAt_idx" ON "notices"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "stored_files_storageKey_key" ON "stored_files"("storageKey");

-- CreateIndex
CREATE INDEX "stored_files_familyId_idx" ON "stored_files"("familyId");

-- CreateIndex
CREATE INDEX "stored_files_status_createdAt_idx" ON "stored_files"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "stored_files_id_familyId_key" ON "stored_files"("id", "familyId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_fileId_key" ON "documents"("fileId");

-- CreateIndex
CREATE INDEX "documents_familyId_childId_category_documentOn_idx" ON "documents"("familyId", "childId", "category", "documentOn");

-- CreateIndex
CREATE INDEX "documents_familyId_createdAt_idx" ON "documents"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "documents_familyId_consentUserId_idx" ON "documents"("familyId", "consentUserId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_id_childId_key" ON "documents"("id", "childId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_fileId_familyId_key" ON "documents"("fileId", "familyId");

-- CreateIndex
CREATE UNIQUE INDEX "download_tokens_tokenHash_key" ON "download_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "download_tokens_expiresAt_idx" ON "download_tokens"("expiresAt");

-- CreateIndex
CREATE INDEX "size_entries_familyId_idx" ON "size_entries"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "size_entries_childId_kind_key" ON "size_entries"("childId", "kind");

-- CreateIndex
CREATE INDEX "gift_items_familyId_childId_idx" ON "gift_items"("familyId", "childId");

-- CreateIndex
CREATE UNIQUE INDEX "gift_items_id_familyId_key" ON "gift_items"("id", "familyId");

-- CreateIndex
CREATE INDEX "gift_reservations_membershipId_idx" ON "gift_reservations"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "gift_reservations_giftId_familyId_key" ON "gift_reservations"("giftId", "familyId");

-- CreateIndex
CREATE INDEX "activities_familyId_childId_idx" ON "activities"("familyId", "childId");

-- CreateIndex
CREATE INDEX "activities_weekday_idx" ON "activities"("weekday");

-- CreateIndex
CREATE INDEX "billing_events_provider_externalSubscriptionId_occurredAt_idx" ON "billing_events"("provider", "externalSubscriptionId", "occurredAt");

-- CreateIndex
CREATE INDEX "billing_events_subjectRef_idx" ON "billing_events"("subjectRef");

-- CreateIndex
CREATE UNIQUE INDEX "billing_events_provider_externalEventId_key" ON "billing_events"("provider", "externalEventId");

-- CreateIndex
CREATE INDEX "billing_intents_userId_provider_createdAt_idx" ON "billing_intents"("userId", "provider", "createdAt");

-- CreateIndex
CREATE INDEX "billing_intents_resolvedAt_createdAt_idx" ON "billing_intents"("resolvedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "billing_intents_provider_externalCheckoutId_key" ON "billing_intents"("provider", "externalCheckoutId");

-- CreateIndex
CREATE INDEX "subscriptions_familyId_idx" ON "subscriptions"("familyId");

-- CreateIndex
CREATE INDEX "subscriptions_status_currentPeriodEnd_idx" ON "subscriptions"("status", "currentPeriodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_externalSubscriptionId_familyId_key" ON "subscriptions"("provider", "externalSubscriptionId", "familyId");

-- CreateIndex
CREATE INDEX "export_requests_familyId_createdAt_idx" ON "export_requests"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "export_requests_requestedBy_idx" ON "export_requests"("requestedBy");

-- CreateIndex
CREATE INDEX "export_requests_status_expiresAt_idx" ON "export_requests"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "export_requests_fileId_familyId_key" ON "export_requests"("fileId", "familyId");

-- CreateIndex
CREATE INDEX "external_cancellations_entityId_idx" ON "external_cancellations"("entityId");

-- CreateIndex
CREATE INDEX "external_cancellations_confirmedAt_lastAttemptAt_idx" ON "external_cancellations"("confirmedAt", "lastAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "external_cancellations_provider_externalSubscriptionId_key" ON "external_cancellations"("provider", "externalSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_dedupeKey_key" ON "jobs"("dedupeKey");

-- CreateIndex
CREATE INDEX "jobs_status_runAt_idx" ON "jobs"("status", "runAt");

-- CreateIndex
CREATE INDEX "jobs_finishedAt_idx" ON "jobs"("finishedAt");

-- AddForeignKey
ALTER TABLE "passkey_credentials" ADD CONSTRAINT "passkey_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passkey_challenges" ADD CONSTRAINT "passkey_challenges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "refresh_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_keys" ADD CONSTRAINT "family_keys_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_createdById_familyId_fkey" FOREIGN KEY ("createdById", "familyId") REFERENCES "memberships"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_fromMembershipId_familyId_fkey" FOREIGN KEY ("fromMembershipId", "familyId") REFERENCES "memberships"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_toMembershipId_familyId_fkey" FOREIGN KEY ("toMembershipId", "familyId") REFERENCES "memberships"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_photoFileId_familyId_fkey" FOREIGN KEY ("photoFileId", "familyId") REFERENCES "stored_files"("id", "familyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_contacts" ADD CONSTRAINT "emergency_contacts_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_contacts" ADD CONSTRAINT "emergency_contacts_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_doctorId_familyId_fkey" FOREIGN KEY ("doctorId", "familyId") REFERENCES "doctors"("id", "familyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_documents" ADD CONSTRAINT "visit_documents_visitId_childId_fkey" FOREIGN KEY ("visitId", "childId") REFERENCES "visits"("id", "childId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_documents" ADD CONSTRAINT "visit_documents_documentId_childId_fkey" FOREIGN KEY ("documentId", "childId") REFERENCES "documents"("id", "childId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergies" ADD CONSTRAINT "allergies_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_conditions" ADD CONSTRAINT "health_conditions_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_links" ADD CONSTRAINT "emergency_links_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccine_records" ADD CONSTRAINT "vaccine_records_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccine_records" ADD CONSTRAINT "vaccine_records_documentId_childId_fkey" FOREIGN KEY ("documentId", "childId") REFERENCES "documents"("id", "childId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_preferences" ADD CONSTRAINT "reminder_preferences_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_deliveries" ADD CONSTRAINT "reminder_deliveries_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_deliveries" ADD CONSTRAINT "reminder_deliveries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_delivery_doses" ADD CONSTRAINT "reminder_delivery_doses_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "reminder_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_delivery_doses" ADD CONSTRAINT "reminder_delivery_doses_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_fileId_familyId_fkey" FOREIGN KEY ("fileId", "familyId") REFERENCES "stored_files"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "download_tokens" ADD CONSTRAINT "download_tokens_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "stored_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "download_tokens" ADD CONSTRAINT "download_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "download_tokens" ADD CONSTRAINT "download_tokens_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parse_usage" ADD CONSTRAINT "parse_usage_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "size_entries" ADD CONSTRAINT "size_entries_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_items" ADD CONSTRAINT "gift_items_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_reservations" ADD CONSTRAINT "gift_reservations_giftId_familyId_fkey" FOREIGN KEY ("giftId", "familyId") REFERENCES "gift_items"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_reservations" ADD CONSTRAINT "gift_reservations_membershipId_familyId_fkey" FOREIGN KEY ("membershipId", "familyId") REFERENCES "memberships"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_childId_familyId_fkey" FOREIGN KEY ("childId", "familyId") REFERENCES "children"("id", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_intents" ADD CONSTRAINT "billing_intents_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_intents" ADD CONSTRAINT "billing_intents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_entitlements" ADD CONSTRAINT "family_entitlements_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_fileId_familyId_fkey" FOREIGN KEY ("fileId", "familyId") REFERENCES "stored_files"("id", "familyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Constraints, triggers and functions that Prisma cannot express.
ALTER TABLE memberships ADD CONSTRAINT memberships_owner_is_parent CHECK (NOT "isOwner" OR (role = 'PARENT' AND status = 'ACTIVE'));
ALTER TABLE memberships ADD CONSTRAINT memberships_nanny_term CHECK (role <> 'NANNY' OR "expiresAt" IS NOT NULL);
ALTER TABLE invites ADD CONSTRAINT invites_nanny_term CHECK (role <> 'NANNY' OR "accessExpiresAt" IS NOT NULL);
CREATE UNIQUE INDEX memberships_one_owner ON memberships ("familyId") WHERE "isOwner";
CREATE UNIQUE INDEX ownership_transfers_one_pending ON ownership_transfers ("familyId") WHERE status = 'PENDING';
CREATE UNIQUE INDEX consents_one_active ON consents ("familyId", "userId", kind) WHERE "withdrawnAt" IS NULL;
ALTER TABLE vaccine_records ADD CONSTRAINT vaccine_records_identity CHECK (("doseKey" IS NULL) <> ("customNameEnc" IS NULL));
ALTER TABLE activities ADD CONSTRAINT activities_weekday CHECK (weekday BETWEEN 1 AND 7);

CREATE FUNCTION audit_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('kp.audit_purge', true) = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'audit_log is append-only';
END $$;
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_guard();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard();
CREATE FUNCTION audit_purge_expired() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp SET kp.audit_purge = 'on' AS $$
DECLARE n bigint; BEGIN
  DELETE FROM public.audit_log WHERE "createdAt" < now() - interval '1 year'; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
CREATE FUNCTION audit_purge_family(fid uuid) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp SET kp.audit_purge = 'on' AS $$
DECLARE n bigint; BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.families WHERE id = fid AND status = 'PURGING') THEN RAISE EXCEPTION 'family is not being purged'; END IF;
  DELETE FROM public.audit_log WHERE "familyId" = fid; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
CREATE UNIQUE INDEX refresh_tokens_one_live_successor ON refresh_tokens ("parentId") WHERE "supersededAt" IS NULL;
ALTER TABLE login_challenges ADD CONSTRAINT login_challenges_code_length CHECK ("codeLength" IN (6, 12));
