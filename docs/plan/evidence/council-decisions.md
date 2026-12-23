# Council decisions (binding). Integrate into PLAN.md body + schema draft; fill "Решения совета" as: вопрос → решение → причина → что изменено.

## Five questions
1. Birth/visit dates and vaccine codes in plain text: accept. Residual risk in DPIA. DB dumps encrypted before upload to a public key whose private half is off the server.
2. Second parent withdrawing consent: delete only rows THEY CREATED. consentUserId is set at creation and never changed on edit. Single-value fields (blood group, notes): last setter. Show counts, notify other parent. Emergency links stay (live data). Owner withdrawal deletes all of that kind after confirmation (brief), notifies the second parent. Leaving/removal/account deletion is NOT withdrawal: rows are reassigned to a remaining parent with active consent of that kind, otherwise warn and delete.
3. Inactive child: allergies, medications, blood group editable on every plan (split blood group from notes). Reason: stale emergency card is a safety failure. Deviation from brief, recorded in OWNER-QUEUE.
4. /e/:token served by api: approve; proxy routes /e/* straight to api.
5. Child photo via Bearer: approve; no-store, no disk cache, lookup by (childId, familyId), purpose CHILD_PHOTO only; fetched via API client (web <img> cannot send headers); resized before upload.

## Security
- S1 Parent removed/leaves/demoted: same transaction revokes all open invites and emergency links of the family, cancels pending transfers involving them, notifies remaining parents to reissue QR.
- S2 RECOVERY transfer: push + blocking in-app screen for the owner, objection from any live session; after objection a new request only after 90 days; for 30 days after a RECOVERY transfer the new owner cannot remove the former owner or request family deletion. Email objection link opens a page; only POST objects. Family deletion notifies every parent on day 0 and 23; export available until purge.
- S3 Refresh: reuse tolerated without time limit until the successor is confirmed (its access or refresh token was used); after that reuse revokes the session. Client: single-flight refresh; wipe only on explicit 401 SESSION_REVOKED, never on 429/5xx/network. Schema: parentId not unique; confirmedAt, supersededAt.
- S4 Daily backup also copies encrypted objects to the backup bucket; deleted ones leave within 30 days. Restore test opens one document. Fix the "files deleted immediately" wording.
- S5 Export: explicit include/exclude list test; tokens, hashes, keys, invites, sessions, jobs excluded. Consent withdrawal and child purge delete existing exports containing that data. PARENT_REMOVED download checks requestedBy + exportUntil, not membership.
- S6 NODE_ENV=production refuses to start with any fake provider selected or missing/sample secret; an unconfigured integration must be explicitly `disabled`. RevenueCat HMAC mandatory in production.
- S7 Health writes lock active consent row FOR SHARE, withdrawal FOR UPDATE. Purge starts with a conditional UPDATE to PURGING rechecking status and 30 days; afterwards restore is impossible. Add ChildStatus.PURGING. Tombstone copied to storage before the first destructive step.
- S8 Emergency page: rate-limit, counter, audit are best effort; unknown-token limit never blocks a valid token; failure serves the card and alerts Sentry.
- S9 Login code: the brief says only "one-time code". Keep 6 digits with OS autofill for usability, but cap at 5 attempts per challenge AND 20 failed attempts per e-mail per 24 h, then require waiting; alert when global failure rate spikes. PATCH /me does not accept email.
- S10 Review login: off by default, ≥12 random characters, valid until REVIEW_LOGIN_UNTIL, bound to one seeded family, cannot create families or create/accept invites; startup fails if that user is in any other family.
- S11 Startup: every masterKeyId in family_keys must be present and one DEK per key must unwrap; old key removed only when unused and 30 days passed.
- S12 Redact /e/*, /downloads/*, /i/*, objection links in proxy, api, Next, Sentry.
- S13 PARENT invites live 48 h, others 7 days; all parents notified when someone joins.
- S14 Child.photoFileId and ExportRequest.fileId: composite FK (fileId, familyId), NoAction; clear before deletion.
- S15 Every purge first marks files DELETING and decrements storageBytes in the same tx; a job deletes objects, then rows. Test: no object without a live owner. DOCUMENTS withdrawal nulls VaccineRecord.documentId.
- S16 Ending a membership runs a hook (registry): deletes gift reservations, etc. Core registries: ConsentEraser, ChildPurger, MembershipEnded.

## Billing
- B1 Before insert take pg_advisory_xact_lock(hash(provider, externalSubscriptionId)), then family lock; whenever a mapping appears, refold all stored events of that subscription/subject.
- B2 Add BillingIntent(id, familyId, userId, provider, externalCheckoutId?, createdAt, resolvedAt?). Reconcile daily all non-ENDED subscriptions + unresolved intents ≤7 days; also on return from checkout. Reconcile event carries provider status, period end, last transaction; counts as payment only if the provider reports it paid.
- B3 paidThrough = period end of the latest non-refunded paid transaction by occurredAt, not max. PRODUCT_CHANGE alone never changes it.
- B4 Family binding appended as local.bind {familyId} events; latest valid wins. Payer left: rebinding effective from the next paid period. Payer in two families keeps the first binding.
- B5 Complete event table: trialing/trial → access to trial end; UNCANCELLATION and subscription.update by object.status → ACTIVE; CANCELLATION with BILLING_ERROR → PAST_DUE; BILLING_ISSUE without grace → paidThrough; SUBSCRIPTION_EXTENDED; TRANSFER → reread both users; lookup also original_app_user_id + aliases; tie order for RevenueCat then event id; refund ends access at refund time without the 72 h margin. "Verify in Creem test mode": shared transaction id between paid and refund; resend keeps updated_at.
- B6 Creem cancel at the deletion request; PURGING does not start until confirmed.
- B7 RW and FAM never apply to DELETE. Active-child fallback considers only ACTIVE children.
- B8 Restore purchases always reachable in iOS settings. Creem routes accept WEB sessions only. Invoices via Creem portal.
- B9 BillingEvent: export subscriptions and payments; pseudonymise subjectRef on purge; retention → OWNER-QUEUE.
- B10 resolveAccess + enforcement ship in package 0; packages 1-5 apply them; tests seed family_entitlements; package 6 only writes entitlements and adds the cross-route test. A mutating route without a declared plan mode fails a test.

## Time
- T1 Vaccine reminders grouped by child and window date.
- T2 Calendar version chosen by event date in the country's zone; open window, not done, no start delivery for that dose → next reminderTime. Point ages (UA) have no end reminder. Need delivery lookup by dose.
- T3 Job.lockToken, lease renewed every 30 s, completion requires the token.
- T4 Definite Expo rejection (429, 5xx, refused) → FAILED, retryable; ambiguous timeout not retried. No send after the event. Create/edit/timezone/preference changes replan immediately.
- T5 Notice.dedupeKey unique; each letter its own job keyed <entity>:<id>:<step>; age checks are "threshold passed and not notified". Month ages clamp to month end.

## Product / structure
- P1 VaccineRecord.doneOn nullable ("дата не указана"); POST C/vaccinations/records/bulk {doseKeys[], doneOn?}; onboarding "отметить все до сегодня", then untick.
- P2 Onboarding: child → allergies → vaccinations → doctors → invite; every step after child has "Позже"; family created silently with the child; HEALTH_DATA is one unticked checkbox on the first health screen; other consents at first use. "≤5 minutes" accepted at the combined run after 2/3/4.
- P3 Package 0 creates every mobile route/layout stub and a `home` slot; one e2e spec per package, the coordinator owns the combined family.spec.ts.
- P4 Package 4 sets exportUntil, creates the PARENT_REMOVED export request, changes child status; snapshot, download, physical purge accepted in 7. Nothing is released before 7.
- P5 Visits accept documentIds[]; package 3 fills the picker slot.
- P6 Schema: add AuditAction.CHILD_ARCHIVED, DOCUMENT_PARSED. Drop PasskeyCredential, ReminderKind.ACTIVITY, Activity.timezone. Passkey → "Не закончено". Marketing e-mail: opt-in field only.
- P7 Pin every version exactly, including aws-sdk, resend, expo-server-sdk; eas.json owned by 0A; reduced motion and tablet acceptance in 0D and 7.
- P8 Only the owner removes the other parent: record as a decision.
- P9 Split package 0 into sequential 0A, 0B, 0C, 0D:
  0A workspace+shared: root files, all package.json + lockfile, .env.example, eas.json, config/, packages/shared/, infra/compose.dev.yml, scripts/. All deps, permission matrix, resolveAccess, tokens, i18n, zod indexes. Accept: clean install, lint, typecheck, build, matrix/plan/dictionary tests.
  0B api core: apps/api/prisma, src/main.ts, app.module.ts, src/core, stub modules for 1-7, fakes, synthetic generator, T/core, T/audit, T/jobs, T/authz/declared.spec.ts.
  0C identity+family api: api/{auth,me,families,consents,notices}, fixtures, T/{auth,consents}, remaining T/authz.
  0D clients: apps/mobile (core, ui, auth, all stubs), apps/web skeleton, e2e skeleton; no package.json edits.

## Tests to strengthen (section 8)
fold.spec: payload fixtures from provider docs + omission, refund, trial, unpaid, period change, transfer, sandbox; webhooks.spec: parallel checkout.completed + paid on Postgres; read-only.spec generated from the route registry × active child/inactive child/lapsed family; T/jobs/scheduler.spec.ts (crash before/after send, expired lease, late start, edit after planning, timezone change, DST gap/overlap); calendar: 31 Aug + 6 months, 29 Feb, "6. rok życia" boundaries, 31 Dec/1 Jan in Kyiv and Warsaw; store wording test for iOS AND Android; subscribe.spec ends by checking rights in the mobile-web app. Real providers: "не измерено".
