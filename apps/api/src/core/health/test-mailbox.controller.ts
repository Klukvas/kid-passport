import { Controller, Get, Inject, Query } from '@nestjs/common';
import { testMailboxQuerySchema, testMailboxSchema } from '@kp/shared';
import { type z } from 'zod';
import { Public } from '../authz/declarations.js';
import { serialize } from '../http/serialize.js';
import { zod } from '../http/zod.pipe.js';
import { FakeMail, MAIL, type MailProvider } from '../mail/mail.js';

/** Registered only when NODE_ENV=test: it exposes login codes. */
@Controller('test/mailbox')
export class TestMailboxController {
  constructor(@Inject(MAIL) private readonly mail: MailProvider) {}

  @Public('end-to-end tests read the fake mail')
  @Get()
  read(@Query(zod(testMailboxQuerySchema)) { to }: z.infer<typeof testMailboxQuerySchema>) {
    const messages = this.mail instanceof FakeMail ? this.mail.messages : [];
    return serialize(testMailboxSchema, {
      messages: messages
        .filter((message) => !to || message.to === to.toLowerCase())
        .map((message) => ({ ...message, sentAt: message.sentAt.toISOString() })),
    });
  }
}
