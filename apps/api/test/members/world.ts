import { randomUUID } from 'node:crypto';
import { JobRunner } from '../../src/core/jobs/job-runner.js';
import { type TestApp } from '../helpers/app.js';
import { resetLimits } from '../helpers/auth.js';
import { createPerson, type Person } from '../helpers/family.js';
import { client, type FamilyWorld } from '../health/world.js';

export { client, familyWorld, startApp } from '../health/world.js';
export type { FamilyWorld, TestApp, Person } from '../health/world.js';

export const DAY = 86_400_000;

export const membership = (t: TestApp, who: Person) =>
  t.prisma.membership.findUniqueOrThrow({ where: { id: who.membershipId! } });

/**
 * Runs everything that is due. `waiting` names a kind whose planned jobs are brought forward; a
 * job that puts itself off again is left for the next call.
 */
export async function runJobs(t: TestApp, waiting?: string): Promise<void> {
  if (waiting) {
    await t.prisma.job.updateMany({
      where: { kind: waiting, status: 'READY' },
      data: { runAt: new Date() },
    });
  }
  const runner = t.app.get(JobRunner);
  while ((await runner.tick()) > 0);
}

/** Creates an invitation through the API and lets a new person accept it. */
export async function joinAs(t: TestApp, w: FamilyWorld, body: object, who?: Person) {
  await resetLimits(t);
  const person = who ?? (await createPerson(t));
  const invite = await client(t, w.owner).post(`${w.base}/invites`, body).expect(201);
  await client(t, person)
    .post('/v1/invites/accept', {
      token: (invite.body as { token: string }).token,
      displayName: 'Member',
    })
    .expect(200);
  const row = await t.prisma.membership.findUniqueOrThrow({
    where: { familyId_userId: { familyId: w.familyId, userId: person.userId } },
  });
  return { ...person, membershipId: row.id };
}

export const allergy = (w: FamilyWorld, userId: string, createdAt = new Date()) => ({
  id: randomUUID(),
  familyId: w.familyId,
  childId: w.childId,
  allergenEnc: new Uint8Array([1]),
  consentUserId: userId,
  createdAt,
});
