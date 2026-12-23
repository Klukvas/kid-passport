import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';

/** The store review login: off unless configured, and tied to one demo family. */
@Injectable()
export class ReviewAccount implements OnModuleInit {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    const email = this.email();
    if (!email) return;
    const families = await this.prisma.membership.count({
      where: { status: 'ACTIVE', user: { email } },
    });
    if (families > 1) throw new Error('the review login user belongs to more than one family');
  }

  /** True while the login is configured, expired or not: such a user never gets a family. */
  isReviewEmail(email: string): boolean {
    return email === this.email();
  }

  /** The fixed code of this e-mail; null for everyone else and after REVIEW_LOGIN_UNTIL. */
  loginFor(email: string, now: Date): { code: string; until: Date } | null {
    if (!this.isReviewEmail(email)) return null;
    const until = new Date(this.env.REVIEW_LOGIN_UNTIL!);
    return until > now ? { code: this.env.REVIEW_LOGIN_CODE!, until } : null;
  }

  private email(): string | undefined {
    return this.env.REVIEW_LOGIN_EMAIL?.trim().toLowerCase();
  }
}
