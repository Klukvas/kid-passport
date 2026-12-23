import { randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type BeforeApplicationShutdown } from '@nestjs/common';
import { type VerifyCodeRequest } from '@kp/shared';
import { ENV, type Env } from '../../core/config/env.js';
import { AppHmac, safeEqual } from '../../core/crypto/app-hmac.js';
import { ApiError } from '../../core/http/errors.js';
import { describeError } from '../../core/logging/redact.js';
import { MAIL, type MailProvider } from '../../core/mail/mail.js';
import { captureError, captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { addressSubject } from '../../core/rate-limit/address-subject.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { type Locale, type User } from '../../generated/prisma/client.js';
import { loginCodeMail } from './code-mail.js';
import { ReviewAccount } from './review-account.js';
import { SessionService, type IssuedSession } from './session.service.js';

export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;
export const THROTTLE_FAILURES = 20;
const DAY_MS = 86_400_000;

export interface CodeRequest {
  challengeId: string;
  codeLength: 6 | 12;
  /** Sends the letter; the caller runs it after the response is out. */
  deliver: () => void;
}

@Injectable()
export class LoginCodeService implements BeforeApplicationShutdown {
  private readonly logger = new Logger('LoginCode');
  private readonly sending = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly hmac: AppHmac,
    private readonly limiter: RateLimiter,
    private readonly review: ReviewAccount,
    private readonly sessions: SessionService,
    @Inject(MAIL) private readonly mail: MailProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async beforeApplicationShutdown(): Promise<void> {
    await Promise.all(this.sending);
  }

  /** Does the same work for known and unknown e-mails: the account is never looked up. */
  async request(email: string, locale: Locale, ip: string): Promise<CodeRequest> {
    await this.limitRequest(email, ip);
    const now = new Date();
    const review = this.review.loginFor(email, now);
    const throttle = await this.prisma.loginThrottle.findUnique({
      where: { emailKey: this.emailKey(email) },
    });
    const long = (throttle?.longCodesUntil ?? now) > now;
    const codeLength = review || long ? 12 : 6;
    const code = review?.code ?? String(randomInt(10 ** codeLength)).padStart(codeLength, '0');
    const expiresAt = new Date(
      Math.min(now.getTime() + CODE_TTL_MS, review?.until.getTime() ?? Infinity),
    );
    const id = randomUUID();
    await this.prisma.loginChallenge.create({
      data: {
        id,
        email,
        codeHash: this.hmac.mac('login-code', id, email, code),
        codeLength,
        expiresAt,
        createdAt: now,
      },
    });
    const deliver = review ? () => {} : () => this.send(email, locale, code);
    return { challengeId: id, codeLength, deliver };
  }

  /** Consumes the challenge and opens a session; creates the user on the first sign-in. */
  async verify(input: VerifyCodeRequest, ip: string): Promise<IssuedSession & { user: User }> {
    await this.limitVerify(ip);
    const email = input.email;
    let wrongCode = false;
    const result = await this.prisma.$transaction(async (tx) => {
      const emailKey = this.emailKey(email);
      // Serialises every check of one e-mail: attempts, the failure count and single use.
      const lock = Buffer.from(emailKey).toString('base64');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const outcome = await this.consume(tx, input, emailKey);
      wrongCode = outcome === 'wrong';
      if (outcome !== 'ok') return null;
      const user = await tx.user.upsert({
        where: { email },
        create: { id: randomUUID(), email, locale: input.locale, timezone: input.timezone },
        update: {},
      });
      if (user.purgingAt) return null;
      const kind = input.client === 'web' ? 'WEB' : 'MOBILE';
      const session = await this.sessions.create(tx, user.id, kind, input.deviceLabel);
      return { ...session, user };
    });
    // Outside the transaction: the limiter needs a connection of its own.
    if (wrongCode) await this.watchFailures();
    // Thrown after the commit, so that the failed attempt stays counted.
    if (!result) {
      throw new ApiError('VALIDATION', { fields: [{ path: 'code', code: 'invalid_code' }] });
    }
    return result;
  }

  private async consume(
    tx: Tx,
    { challengeId, email, code }: VerifyCodeRequest,
    emailKey: Uint8Array<ArrayBuffer>,
  ): Promise<'ok' | 'wrong' | 'unusable'> {
    const now = new Date();
    const challenge = await tx.loginChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || challenge.email !== email) return 'unusable';
    if (challenge.consumedAt || challenge.expiresAt <= now) return 'unusable';
    if (challenge.attempts >= MAX_ATTEMPTS) return 'unusable';
    if (challenge.codeLength === 6) {
      const throttle = await tx.loginThrottle.findUnique({ where: { emailKey } });
      if ((throttle?.longCodesUntil ?? now) > now) return 'unusable';
    }
    const hash = this.hmac.mac('login-code', challenge.id, email, code);
    if (!safeEqual(hash, challenge.codeHash)) {
      await tx.loginChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      await this.recordFailure(tx, email, emailKey, now);
      return 'wrong';
    }
    await tx.loginChallenge.update({ where: { id: challenge.id }, data: { consumedAt: now } });
    return 'ok';
  }

  /** Kept for unknown e-mails too. It never blocks a login, it only makes the codes longer. */
  private async recordFailure(
    tx: Tx,
    email: string,
    emailKey: Uint8Array<ArrayBuffer>,
    now: Date,
  ): Promise<void> {
    const current = await tx.loginThrottle.findUnique({ where: { emailKey } });
    const fresh = !current || current.windowStart.getTime() <= now.getTime() - DAY_MS;
    const failedCount = fresh ? 1 : current.failedCount + 1;
    const data = {
      failedCount,
      windowStart: fresh ? now : current.windowStart,
      ...(failedCount >= THROTTLE_FAILURES && {
        longCodesUntil: new Date(now.getTime() + DAY_MS),
      }),
    };
    await tx.loginThrottle.upsert({
      where: { emailKey },
      create: { emailKey, ...data },
      update: data,
    });
    if (failedCount >= THROTTLE_FAILURES) {
      await tx.loginChallenge.updateMany({
        where: { email, codeLength: 6, consumedAt: null },
        data: { consumedAt: now },
      });
    }
  }

  /** All limits of POST /auth/code. */
  private async limitRequest(email: string, ip: string): Promise<void> {
    const address = addressSubject(ip);
    const pair = `${email}|${address}`;
    await this.limiter.consume({
      action: 'code-request-ip',
      subject: address,
      limit: 30,
      windowSeconds: 3600,
    });
    await this.limiter.consume({
      action: 'code-request-interval',
      subject: pair,
      limit: 1,
      windowSeconds: 60,
    });
    await this.limiter.consume({
      action: 'code-request-pair',
      subject: pair,
      limit: 5,
      windowSeconds: 3600,
    });
    // Only a signal: refusing here would let a stranger lock the owner out.
    const daily = await this.limiter.hit({
      action: 'code-request-email',
      subject: email,
      limit: 30,
      windowSeconds: 86_400,
    });
    if (daily.count === 31) captureSignal('login_code_flood');
  }

  /** All limits of POST /auth/verify; the 5 attempts per challenge are on the challenge row. */
  private async limitVerify(ip: string): Promise<void> {
    await this.limiter.consume({
      action: 'code-verify-ip',
      subject: addressSubject(ip),
      limit: 30,
      windowSeconds: 3600,
    });
  }

  private async watchFailures(): Promise<void> {
    const total = await this.limiter.hit({
      action: 'code-failure-total',
      subject: 'all',
      limit: 500,
      windowSeconds: 3600,
    });
    if (total.count === 501) captureSignal('login_failure_spike');
  }

  private send(email: string, locale: Locale, code: string): void {
    const message = loginCodeMail(email, locale, code, CODE_TTL_MS / 60_000, this.env.BRAND_NAME);
    const sent = this.mail
      .send(message)
      .catch((error: unknown) => {
        this.logger.error(describeError(error));
        captureError(error, { code: 'login_mail' });
      })
      .finally(() => this.sending.delete(sent));
    this.sending.add(sent);
  }

  private emailKey(email: string): Uint8Array<ArrayBuffer> {
    return this.hmac.mac('login-email', email);
  }
}
